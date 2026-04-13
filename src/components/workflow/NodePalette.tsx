import { useState, useEffect } from 'react';
import {
  Bot, Zap, GitBranch, MessageSquare, ArrowRight, Globe, Clock,
  ChevronDown, ChevronUp, GripVertical, Plug,
  CalendarClock, Mail, FileText, Brain, Tags, Sparkles, ImageIcon, Heart,
  Split, Repeat, Filter, Merge, ShieldAlert,
  Send, Hash, Database, Table2, Reply,
  Variable, Code2, Braces, Type, Calculator,
  MessageCircle, Bell, Smartphone,
  Upload, FileDown, FileSpreadsheet,
  ScrollText, Archive, Search,
} from 'lucide-react';
import clsx from 'clsx';
import { useApi } from '../../api/useApi';
import type { CatalogApp } from '../../api/types';

interface NodeTemplate {
  type: string;
  label: string;
  icon: typeof Bot;
  color: string;
  category: 'triggers' | 'ai' | 'logic' | 'integrations' | 'apps' | 'data' | 'communication' | 'files' | 'utilities';
  description: string;
}

const NODE_TEMPLATES: NodeTemplate[] = [
  // ── Triggers ──
  { type: 'trigger', label: 'Manual Trigger', icon: Zap, category: 'triggers', color: 'text-amber-400 bg-amber-500/10 border-amber-500/30 hover:bg-amber-500/20', description: 'Start workflow manually' },
  { type: 'schedule', label: 'Schedule', icon: CalendarClock, category: 'triggers', color: 'text-amber-400 bg-amber-500/10 border-amber-500/30 hover:bg-amber-500/20', description: 'Cron / interval trigger' },
  { type: 'email_trigger', label: 'Email Trigger', icon: Mail, category: 'triggers', color: 'text-amber-400 bg-amber-500/10 border-amber-500/30 hover:bg-amber-500/20', description: 'Trigger on incoming email' },
  { type: 'form_trigger', label: 'Form Submit', icon: FileText, category: 'triggers', color: 'text-amber-400 bg-amber-500/10 border-amber-500/30 hover:bg-amber-500/20', description: 'Trigger on form submission' },

  // ── AI Nodes ──
  { type: 'ai_action', label: 'AI Action', icon: Bot, category: 'ai', color: 'text-violet-400 bg-violet-500/10 border-violet-500/30 hover:bg-violet-500/20', description: 'AI processes data' },
  { type: 'ai_decision', label: 'AI Decision', icon: GitBranch, category: 'ai', color: 'text-violet-400 bg-violet-500/10 border-violet-500/30 hover:bg-violet-500/20', description: 'AI classifies / routes' },
  { type: 'ai_transform', label: 'AI Transform', icon: MessageSquare, category: 'ai', color: 'text-violet-400 bg-violet-500/10 border-violet-500/30 hover:bg-violet-500/20', description: 'AI reformats data' },
  { type: 'ai_summarize', label: 'AI Summarize', icon: Brain, category: 'ai', color: 'text-violet-400 bg-violet-500/10 border-violet-500/30 hover:bg-violet-500/20', description: 'Summarize long text' },
  { type: 'ai_classify', label: 'AI Classify', icon: Tags, category: 'ai', color: 'text-violet-400 bg-violet-500/10 border-violet-500/30 hover:bg-violet-500/20', description: 'Categorize into labels' },
  { type: 'ai_extract', label: 'AI Extract', icon: Sparkles, category: 'ai', color: 'text-violet-400 bg-violet-500/10 border-violet-500/30 hover:bg-violet-500/20', description: 'Extract structured data' },
  { type: 'ai_generate_image', label: 'AI Image Gen', icon: ImageIcon, category: 'ai', color: 'text-violet-400 bg-violet-500/10 border-violet-500/30 hover:bg-violet-500/20', description: 'Generate images via AI' },
  { type: 'ai_sentiment', label: 'AI Sentiment', icon: Heart, category: 'ai', color: 'text-violet-400 bg-violet-500/10 border-violet-500/30 hover:bg-violet-500/20', description: 'Analyze sentiment / tone' },

  // ── Logic ──
  { type: 'condition', label: 'Condition', icon: GitBranch, category: 'logic', color: 'text-blue-400 bg-blue-500/10 border-blue-500/30 hover:bg-blue-500/20', description: 'Branch on value' },
  { type: 'paths', label: 'Paths', icon: GitBranch, category: 'logic', color: 'text-blue-400 bg-blue-500/10 border-blue-500/30 hover:bg-blue-500/20', description: 'Multi-branch conditional routing' },
  { type: 'switch', label: 'Switch', icon: Split, category: 'logic', color: 'text-blue-400 bg-blue-500/10 border-blue-500/30 hover:bg-blue-500/20', description: 'Multi-way branching' },
  { type: 'loop', label: 'Loop', icon: Repeat, category: 'logic', color: 'text-blue-400 bg-blue-500/10 border-blue-500/30 hover:bg-blue-500/20', description: 'Iterate over items' },
  { type: 'filter', label: 'Filter', icon: Filter, category: 'logic', color: 'text-blue-400 bg-blue-500/10 border-blue-500/30 hover:bg-blue-500/20', description: 'Filter items by condition' },
  { type: 'merge', label: 'Merge', icon: Merge, category: 'logic', color: 'text-blue-400 bg-blue-500/10 border-blue-500/30 hover:bg-blue-500/20', description: 'Combine multiple branches' },
  { type: 'delay', label: 'Delay', icon: Clock, category: 'logic', color: 'text-blue-400 bg-blue-500/10 border-blue-500/30 hover:bg-blue-500/20', description: 'Wait before next step' },
  { type: 'error_handler', label: 'Error Handler', icon: ShieldAlert, category: 'logic', color: 'text-blue-400 bg-blue-500/10 border-blue-500/30 hover:bg-blue-500/20', description: 'Catch and handle errors' },

  // ── Integrations ──
  { type: 'webhook', label: 'HTTP Request', icon: Globe, category: 'integrations', color: 'text-cyan-400 bg-cyan-500/10 border-cyan-500/30 hover:bg-cyan-500/20', description: 'Call external API' },
  { type: 'email_send', label: 'Send Email', icon: Send, category: 'integrations', color: 'text-cyan-400 bg-cyan-500/10 border-cyan-500/30 hover:bg-cyan-500/20', description: 'Send an email' },
  { type: 'slack', label: 'Slack Message', icon: Hash, category: 'integrations', color: 'text-cyan-400 bg-cyan-500/10 border-cyan-500/30 hover:bg-cyan-500/20', description: 'Post to Slack channel' },
  { type: 'database', label: 'Database', icon: Database, category: 'integrations', color: 'text-cyan-400 bg-cyan-500/10 border-cyan-500/30 hover:bg-cyan-500/20', description: 'Query or write to DB' },
  { type: 'google_sheets', label: 'Google Sheets', icon: Table2, category: 'integrations', color: 'text-cyan-400 bg-cyan-500/10 border-cyan-500/30 hover:bg-cyan-500/20', description: 'Read/write spreadsheets' },
  { type: 'api_response', label: 'API Response', icon: Reply, category: 'integrations', color: 'text-cyan-400 bg-cyan-500/10 border-cyan-500/30 hover:bg-cyan-500/20', description: 'Return API response' },
  { type: 'output', label: 'Output', icon: ArrowRight, category: 'integrations', color: 'text-emerald-400 bg-emerald-500/10 border-emerald-500/30 hover:bg-emerald-500/20', description: 'End / send result' },

  // ── Data ──
  { type: 'set_variable', label: 'Set Variable', icon: Variable, category: 'data', color: 'text-zinc-400 bg-zinc-500/10 border-zinc-500/30 hover:bg-zinc-500/20', description: 'Set or update a variable' },
  { type: 'code', label: 'Code (JS)', icon: Code2, category: 'data', color: 'text-zinc-400 bg-zinc-500/10 border-zinc-500/30 hover:bg-zinc-500/20', description: 'Run custom JavaScript' },
  { type: 'json_parse', label: 'JSON Parse', icon: Braces, category: 'data', color: 'text-zinc-400 bg-zinc-500/10 border-zinc-500/30 hover:bg-zinc-500/20', description: 'Parse or build JSON' },
  { type: 'text_template', label: 'Text Template', icon: Type, category: 'data', color: 'text-zinc-400 bg-zinc-500/10 border-zinc-500/30 hover:bg-zinc-500/20', description: 'Compose text from template' },
  { type: 'math', label: 'Math', icon: Calculator, category: 'data', color: 'text-zinc-400 bg-zinc-500/10 border-zinc-500/30 hover:bg-zinc-500/20', description: 'Math operations on values' },
  { type: 'formatter', label: 'Formatter', icon: Type, category: 'data', color: 'text-zinc-400 bg-zinc-500/10 border-zinc-500/30 hover:bg-zinc-500/20', description: 'Text, number, date transforms' },
  { type: 'lookup_table', label: 'Lookup Table', icon: Search, category: 'data', color: 'text-zinc-400 bg-zinc-500/10 border-zinc-500/30 hover:bg-zinc-500/20', description: 'Map values to other values' },
  { type: 'sub_workflow', label: 'Sub-Workflow', icon: GitBranch, category: 'data', color: 'text-zinc-400 bg-zinc-500/10 border-zinc-500/30 hover:bg-zinc-500/20', description: 'Call another workflow' },

  // ── Communication ──
  { type: 'sms', label: 'Send SMS', icon: Smartphone, category: 'communication', color: 'text-zinc-400 bg-zinc-500/10 border-zinc-500/30 hover:bg-zinc-500/20', description: 'Send SMS via Twilio' },
  { type: 'push_notification', label: 'Push Notify', icon: Bell, category: 'communication', color: 'text-zinc-400 bg-zinc-500/10 border-zinc-500/30 hover:bg-zinc-500/20', description: 'Send push notification' },
  { type: 'discord', label: 'Discord', icon: MessageCircle, category: 'communication', color: 'text-zinc-400 bg-zinc-500/10 border-zinc-500/30 hover:bg-zinc-500/20', description: 'Post to Discord' },

  // ── Files ──
  { type: 'file_upload', label: 'File Upload', icon: Upload, category: 'files', color: 'text-zinc-400 bg-zinc-500/10 border-zinc-500/30 hover:bg-zinc-500/20', description: 'Upload file to storage' },
  { type: 'pdf_generate', label: 'Generate PDF', icon: FileDown, category: 'files', color: 'text-zinc-400 bg-zinc-500/10 border-zinc-500/30 hover:bg-zinc-500/20', description: 'Create PDF from template' },
  { type: 'csv_parse', label: 'CSV Parse', icon: FileSpreadsheet, category: 'files', color: 'text-zinc-400 bg-zinc-500/10 border-zinc-500/30 hover:bg-zinc-500/20', description: 'Parse CSV data' },

  // ── Utilities ──
  { type: 'logger', label: 'Logger', icon: ScrollText, category: 'utilities', color: 'text-zinc-400 bg-zinc-500/10 border-zinc-500/30 hover:bg-zinc-500/20', description: 'Log data for debugging' },
  { type: 'cache', label: 'Cache', icon: Archive, category: 'utilities', color: 'text-zinc-400 bg-zinc-500/10 border-zinc-500/30 hover:bg-zinc-500/20', description: 'Cache / retrieve values' },
];

const CATEGORIES = [
  { key: 'triggers' as const, label: 'Triggers' },
  { key: 'ai' as const, label: 'AI Nodes' },
  { key: 'logic' as const, label: 'Logic' },
  { key: 'integrations' as const, label: 'Integrations' },
  { key: 'apps' as const, label: 'Connected Apps' },
  { key: 'data' as const, label: 'Data' },
  { key: 'communication' as const, label: 'Communication' },
  { key: 'files' as const, label: 'Files' },
  { key: 'utilities' as const, label: 'Utilities' },
];

interface Props {
  onAddNode: (type: string) => void;
}

export default function NodePalette({ onAddNode }: Props) {
  const [collapsed, setCollapsed] = useState(false);
  const [expandedCategory, setExpandedCategory] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [catalogApps, setCatalogApps] = useState<CatalogApp[]>([]);
  const [catalogError, setCatalogError] = useState<string | null>(null);
  const api = useApi();

  // Load popular catalog apps to show as draggable nodes
  useEffect(() => {
    api.integrations.catalog({ popular_only: true }).then(apps => {
      if (!Array.isArray(apps)) { if (import.meta.env.DEV) console.warn('[NodePalette] catalog response is not an array'); return; }
      // Filter to apps that have at least one action (not just triggers)
      // Exclude apps already in the built-in node palette
      const builtInIds = new Set(NODE_TEMPLATES.map(t => t.type));
      const withActions = apps.filter(a =>
        !builtInIds.has(a.id) &&
        Array.isArray(a.actions) && a.actions.some(act => act.type === 'action')
      );
      setCatalogApps(withActions);
    }).catch((e) => { if (import.meta.env.DEV) console.warn('[NodePalette] catalog load failed:', e); setCatalogError('Failed to load integrations'); });
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // Convert catalog apps to NodeTemplates for the "Connected Apps" category
  const catalogTemplates: NodeTemplate[] = catalogApps.map(app => ({
    type: app.id,
    label: app.name,
    icon: Plug,
    color: 'text-cyan-400 bg-cyan-500/10 border-cyan-500/30 hover:bg-cyan-500/20',
    category: 'apps' as const,
    description: `${app.action_count} actions`,
  }));

  const allTemplates = [...NODE_TEMPLATES, ...catalogTemplates];

  const toggleCategory = (key: string) => {
    setExpandedCategory(expandedCategory === key ? null : key);
  };

  const handleDragStart = (event: React.DragEvent, type: string) => {
    event.dataTransfer.setData('application/stryda-node-type', type);
    event.dataTransfer.effectAllowed = 'move';
  };

  const filteredTemplates = search.trim()
    ? allTemplates.filter(t =>
        t.label.toLowerCase().includes(search.toLowerCase()) ||
        t.description.toLowerCase().includes(search.toLowerCase()) ||
        t.type.toLowerCase().includes(search.toLowerCase())
      )
    : allTemplates;

  if (collapsed) {
    return (
      <div className="absolute top-4 left-4 z-10">
        <button
          onClick={() => setCollapsed(false)}
          className="bg-card rounded-xl shadow-2xl border border-border p-2.5 text-zinc-400 hover:text-foreground transition-colors"
          aria-label="Show node palette"
        >
          <ChevronDown size={16} />
        </button>
      </div>
    );
  }

  return (
    <div className="absolute top-4 left-4 z-10 bg-card rounded-2xl shadow-2xl border border-border w-56" role="region" aria-label="Node palette">
      <div className="flex items-center justify-between px-3 py-2.5 border-b border-border">
        <p className="text-[10px] text-zinc-500 uppercase tracking-widest font-semibold">Add Node</p>
        <button onClick={() => setCollapsed(true)} aria-label="Collapse node palette" className="text-zinc-600 hover:text-zinc-300 transition-colors">
          <ChevronUp size={12} />
        </button>
      </div>

      <p className="px-3 py-1.5 text-[10px] text-muted-foreground leading-relaxed">
        Drag nodes from below onto the canvas. Connect them by dragging between the dots on each node.
      </p>

      {/* Search */}
      <div className="px-2 pt-2">
        <input
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search nodes..."
          aria-label="Search workflow nodes"
          className="w-full px-2.5 py-1.5 bg-muted/50 border border-border rounded-lg text-[11px] text-foreground placeholder-zinc-600 focus:ring-1 focus:ring-zinc-500 outline-none"
        />
      </div>

      {catalogError && (
        <div role="alert" className="mx-2 mt-2 px-2 py-1.5 rounded-lg bg-destructive/10 border border-destructive/20 text-[10px] text-destructive">
          {catalogError}
        </div>
      )}

      <div className="p-2 space-y-1 max-h-[calc(100vh-200px)] overflow-y-auto">
        {search.trim() ? (
          // Search results - flat list
          <div className="space-y-0.5">
            {filteredTemplates.length === 0 && (
              <p className="text-[10px] text-zinc-600 text-center py-4">No nodes match "{search}"</p>
            )}
            {filteredTemplates.map((t) => (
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
        ) : (
          // Category view
          CATEGORIES.map(cat => {
            const items = filteredTemplates.filter(t => t.category === cat.key);
            if (items.length === 0) return null;
            const isExpanded = expandedCategory === cat.key || expandedCategory === null;
            return (
              <div key={cat.key}>
                <button
                  onClick={() => toggleCategory(cat.key)}
                  aria-expanded={isExpanded}
                  aria-label={`${cat.label} category, ${items.length} nodes`}
                  className="w-full flex items-center justify-between px-2 py-1.5 text-[10px] font-semibold text-zinc-500 uppercase tracking-wider hover:text-zinc-300 transition-colors"
                >
                  <span>{cat.label} <span className="text-zinc-700 font-normal">{items.length}</span></span>
                  <ChevronDown size={10} className={clsx('transition-transform', isExpanded && 'rotate-180')} aria-hidden="true" />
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
          })
        )}
      </div>
    </div>
  );
}
