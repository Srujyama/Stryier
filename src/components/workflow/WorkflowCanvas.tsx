import { useState, useCallback, useMemo, useRef, useEffect, type DragEvent } from 'react';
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
import { AlignCenter, Undo2, Redo2, Copy, Clipboard } from 'lucide-react';
import WorkflowNode from './WorkflowNode';
import NodeConfigPanel from './NodeConfigPanel';
import NodePalette from './NodePalette';
import CostMeter from './CostMeter';
import type { NodeData, CanvasNode, CanvasEdge } from '../../api/types';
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
  style: { stroke: 'var(--color-border)', strokeWidth: 2 },
  markerEnd: { type: MarkerType.ArrowClosed, width: 14, height: 14, color: 'var(--color-border)' },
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

  // Undo/Redo history
  const historyRef = useRef<{ nodes: Node[]; edges: Edge[] }[]>([]);
  const historyIndexRef = useRef(-1);
  const maxHistory = 50;
  const isUndoRedoRef = useRef(false);

  const pushHistory = useCallback((n: Node[], e: Edge[]) => {
    if (isUndoRedoRef.current) { isUndoRedoRef.current = false; return; }
    const history = historyRef.current;
    const idx = historyIndexRef.current;
    // Truncate any redo stack
    historyRef.current = history.slice(0, idx + 1);
    historyRef.current.push({ nodes: JSON.parse(JSON.stringify(n)), edges: JSON.parse(JSON.stringify(e)) });
    if (historyRef.current.length > maxHistory) historyRef.current.shift();
    historyIndexRef.current = historyRef.current.length - 1;
  }, []);

  const undo = useCallback(() => {
    if (historyIndexRef.current <= 0) return;
    historyIndexRef.current -= 1;
    const state = historyRef.current[historyIndexRef.current];
    isUndoRedoRef.current = true;
    setNodes(state.nodes);
    setEdges(state.edges);
    setHasChanges(true);
  }, [setNodes, setEdges]);

  const redo = useCallback(() => {
    if (historyIndexRef.current >= historyRef.current.length - 1) return;
    historyIndexRef.current += 1;
    const state = historyRef.current[historyIndexRef.current];
    isUndoRedoRef.current = true;
    setNodes(state.nodes);
    setEdges(state.edges);
    setHasChanges(true);
  }, [setNodes, setEdges]);

  // Copy/Paste clipboard
  const clipboardRef = useRef<Node[]>([]);

  const copySelectedNodes = useCallback(() => {
    const selected = nodes.filter(n => n.selected);
    if (selected.length === 0 && selectedNode) {
      const node = nodes.find(n => n.id === selectedNode);
      if (node) clipboardRef.current = [JSON.parse(JSON.stringify(node))];
    } else {
      clipboardRef.current = JSON.parse(JSON.stringify(selected));
    }
  }, [nodes, selectedNode]);

  const pasteNodes = useCallback(() => {
    if (clipboardRef.current.length === 0) return;
    const newNodes: Node[] = clipboardRef.current.map(n => {
      const id = `node-${++nodeIdCounter}`;
      return {
        ...n,
        id,
        position: { x: n.position.x + 50, y: n.position.y + 50 },
        selected: false,
        data: { ...n.data, label: `${n.data.label} (copy)` },
      };
    });
    setNodes(nds => [...nds, ...newNodes]);
    setHasChanges(true);
  }, [setNodes]);

  const duplicateSelected = useCallback(() => {
    copySelectedNodes();
    pasteNodes();
  }, [copySelectedNodes, pasteNodes]);

  // Keyboard shortcuts
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      const isMod = e.metaKey || e.ctrlKey;
      if (isMod && e.key === 'z' && !e.shiftKey) { e.preventDefault(); undo(); }
      if (isMod && e.key === 'z' && e.shiftKey) { e.preventDefault(); redo(); }
      if (isMod && e.key === 'y') { e.preventDefault(); redo(); }
      if (isMod && e.key === 'c') { copySelectedNodes(); }
      if (isMod && e.key === 'v') { e.preventDefault(); pasteNodes(); }
      if (isMod && e.key === 'd') { e.preventDefault(); duplicateSelected(); }
      if (isMod && e.key === 's') { e.preventDefault(); handleSave(); }
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [undo, redo, copySelectedNodes, pasteNodes, duplicateSelected]);

  const nodeTypes = useMemo(() => ({ custom: WorkflowNode }), []);

  // Track changes for save indicator
  const markChanged = useCallback(() => {
    setHasChanges(true);
    // Push to undo history (debounced via timeout)
    setTimeout(() => pushHistory(nodes, edges), 0);
  }, [pushHistory, nodes, edges]);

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
        // Triggers
        trigger: 'New Trigger', schedule: 'Schedule', email_trigger: 'Email Trigger', form_trigger: 'Form Submit',
        // AI
        ai_action: 'AI Action', ai_decision: 'AI Decision', ai_transform: 'AI Transform',
        ai_summarize: 'AI Summarize', ai_classify: 'AI Classify', ai_extract: 'AI Extract',
        ai_generate_image: 'AI Image Gen', ai_sentiment: 'AI Sentiment',
        // Logic
        condition: 'Condition', paths: 'Paths', switch: 'Switch', loop: 'Loop', filter: 'Filter',
        merge: 'Merge', delay: 'Delay', error_handler: 'Error Handler',
        // Integrations
        webhook: 'HTTP Request', email_send: 'Send Email', slack: 'Slack Message',
        database: 'Database Query', google_sheets: 'Google Sheets', api_response: 'API Response', output: 'Output',
        // Data
        set_variable: 'Set Variable', code: 'Run Code', json_parse: 'JSON Parse',
        text_template: 'Text Template', math: 'Math',
        // Communication
        sms: 'Send SMS', push_notification: 'Push Notify', discord: 'Discord Message',
        // Files
        file_upload: 'File Upload', pdf_generate: 'Generate PDF', csv_parse: 'CSV Parse',
        // Utilities
        logger: 'Logger', cache: 'Cache',
      };
      const descriptions: Record<string, string> = {
        trigger: 'Starts the workflow execution', schedule: 'Runs on a cron schedule or interval',
        email_trigger: 'Triggers when an email is received', form_trigger: 'Triggers on form submission',
        ai_action: 'AI processes data and generates output', ai_decision: 'AI makes a classification or routing decision',
        ai_transform: 'AI transforms or reformats data', ai_summarize: 'AI summarizes long text into key points',
        ai_classify: 'AI categorizes input into predefined labels', ai_extract: 'AI extracts structured data from text',
        ai_generate_image: 'Generate images using AI models', ai_sentiment: 'Analyze sentiment and emotional tone',
        condition: 'Branch based on a field value', paths: 'Multi-branch conditional routing',
        switch: 'Route to different branches based on value',
        loop: 'Iterate over a list of items', filter: 'Filter items based on a condition',
        merge: 'Combine results from multiple branches', delay: 'Wait before continuing',
        error_handler: 'Catch and handle errors gracefully',
        webhook: 'Call an external API endpoint', email_send: 'Send an email message',
        slack: 'Post a message to a Slack channel', database: 'Query or write to a database',
        google_sheets: 'Read or write to Google Sheets', api_response: 'Return an API response',
        output: 'Send result or end workflow',
        set_variable: 'Set or update a workflow variable', code: 'Run custom JavaScript code',
        json_parse: 'Parse, transform, or build JSON data', text_template: 'Compose text using a template',
        math: 'Perform math operations on values',
        sms: 'Send an SMS message via Twilio', push_notification: 'Send a push notification',
        discord: 'Post a message to Discord',
        file_upload: 'Upload a file to cloud storage', pdf_generate: 'Generate a PDF from a template',
        csv_parse: 'Parse CSV data into structured rows',
        logger: 'Log data for debugging', cache: 'Store or retrieve cached values',
      };

      const isAI = type.startsWith('ai');

      // Build default data based on type
      const defaults: Record<string, unknown> = {
        type, label: labels[type] || 'New Node', description: descriptions[type] || '',
        requiresApproval: false, approvalMessage: '', timeoutMinutes: 0, timeoutAction: 'reject',
      };

      // AI defaults
      if (isAI) {
        Object.assign(defaults, {
          prompt: '', model: type === 'ai_generate_image' ? 'dall-e-3' : 'claude-sonnet-4-20250514',
          systemPrompt: 'You are a helpful AI assistant processing a workflow step.',
          maxTokens: 2048,
        });
      }

      // Type-specific defaults
      const typeDefaults: Record<string, Record<string, unknown>> = {
        schedule: { cronExpression: '0 9 * * *', timezone: 'UTC' },
        email_trigger: { emailFilter: '' },
        form_trigger: { formFields: '' },
        condition: { conditionField: '', conditionOp: 'equals', conditionValue: '' },
        paths: { paths: [{ name: 'Path A', condition: '' }, { name: 'Path B', condition: '' }] },
        switch: { switchField: '', switchCases: '' },
        loop: { loopSource: '', loopVariable: 'item' },
        filter: { filterField: '', filterOp: 'equals', filterValue: '' },
        merge: { mergeStrategy: 'append' },
        delay: { seconds: 30 },
        error_handler: { errorAction: 'retry', retryCount: 3, fallbackValue: '' },
        webhook: { url: '', method: 'POST', headers: {} },
        email_send: { emailTo: '', emailSubject: '', emailBody: '' },
        slack: { slackChannel: '', slackMessage: '' },
        database: { dbOperation: 'select', dbTable: '', dbQuery: '' },
        google_sheets: { sheetId: '', sheetAction: 'read_rows', sheetRange: '', sheetValues: '' },
        api_response: { statusCode: 200, responseBody: '' },
        output: { message: 'Workflow completed' },
        set_variable: { variableName: '', variableValue: '' },
        code: { codeLanguage: 'javascript', codeBody: '// Your code here\nreturn input;' },
        json_parse: { jsonExpression: '', jsonMode: 'parse' },
        text_template: { templateBody: '' },
        math: { mathExpression: '' },
        sms: { smsTo: '', smsBody: '' },
        push_notification: { pushTitle: '', pushBody: '' },
        discord: { discordWebhookUrl: '', discordMessage: '' },
        file_upload: { uploadDestination: 's3', uploadPath: '' },
        pdf_generate: { pdfTemplate: '', pdfData: '' },
        csv_parse: { csvDelimiter: ',', csvHasHeaders: true },
        logger: { logLevel: 'info', logMessage: '' },
        cache: { cacheAction: 'get', cacheKey: '', cacheTtl: 3600 },
      };

      if (typeDefaults[type]) Object.assign(defaults, typeDefaults[type]);

      const newNode: Node = {
        id,
        type: 'custom',
        position,
        data: defaults as unknown as NodeData,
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
    <div className="flex h-full bg-background" ref={reactFlowWrapper}>
      <div className="flex-1 relative bg-background">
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
          connectionLineStyle={{ stroke: 'var(--color-border)', strokeWidth: 2 }}
          connectionLineType={ConnectionLineType.SmoothStep}
          proOptions={{ hideAttribution: true }}
        >
          <Background variant={BackgroundVariant.Dots} gap={20} size={1} className="!fill-muted-foreground/10" />
          <Controls position="bottom-left" showInteractive={false} />
          <MiniMap
            nodeColor={() => '#71717a'}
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
        <div className="absolute bottom-4 left-1/2 -translate-x-1/2 z-10 flex items-center gap-2" role="toolbar" aria-label="Canvas toolbar">
          <div className="flex items-center gap-1 bg-card rounded-xl border border-border shadow-xl px-1">
            <button onClick={undo} className="p-2.5 text-muted-foreground hover:text-foreground transition-colors" title="Undo (⌘Z)" aria-label="Undo">
              <Undo2 size={14} />
            </button>
            <button onClick={redo} className="p-2.5 text-muted-foreground hover:text-foreground transition-colors" title="Redo (⌘⇧Z)" aria-label="Redo">
              <Redo2 size={14} />
            </button>
            <div className="w-px h-5 bg-border" />
            <button onClick={copySelectedNodes} className="p-2.5 text-muted-foreground hover:text-foreground transition-colors" title="Copy (⌘C)" aria-label="Copy selected nodes">
              <Copy size={14} />
            </button>
            <button onClick={pasteNodes} className="p-2.5 text-muted-foreground hover:text-foreground transition-colors" title="Paste (⌘V)" aria-label="Paste nodes">
              <Clipboard size={14} />
            </button>
          </div>
          <button
            onClick={autoLayout}
            className="flex items-center gap-2 px-4 py-3 bg-card text-foreground rounded-xl text-sm font-medium border border-border hover:bg-accent transition-all shadow-xl"
            title="Auto-align nodes"
            aria-label="Auto-layout nodes"
          >
            <AlignCenter size={14} /> Auto Layout
          </button>
          <button
            onClick={handleSave}
            disabled={saving}
            aria-label={saving ? 'Saving workflow' : hasChanges ? 'Save workflow' : 'Workflow saved'}
            className={clsx(
              'px-8 py-3 rounded-xl font-semibold shadow-xl transition-all',
              hasChanges
                ? 'bg-foreground text-background hover:opacity-90'
                : 'bg-muted text-muted-foreground shadow-none',
              saving && 'opacity-50 cursor-not-allowed',
            )}
          >
            {saving ? 'Saving...' : hasChanges ? 'Save Workflow' : 'Saved'}
          </button>
        </div>

        {/* Selection hint */}
        {selectedEdges.length > 0 && (
          <div role="status" className="absolute top-4 left-1/2 -translate-x-1/2 z-10 bg-card border border-border rounded-xl px-4 py-2 text-xs text-muted-foreground">
            {selectedEdges.length} edge{selectedEdges.length > 1 ? 's' : ''} selected — press <kbd className="bg-muted px-1.5 py-0.5 rounded text-foreground font-mono">Delete</kbd> to remove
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
