import { useState, useEffect, useRef, useCallback } from 'react';
import { BarChart3, Plus, GripVertical, Settings, Trash2, X, Save, TrendingUp, Hash, Table2, Activity, Download, Upload, Copy } from 'lucide-react';
import { Button } from '../components/ui/button';
import { Card } from '../components/ui/card';
import { Input } from '../components/ui/input';
import { Badge } from '../components/ui/badge';

type WidgetType = 'kpi' | 'bar_chart' | 'line_chart' | 'table' | 'counter';

interface Widget {
  id: string; type: WidgetType; title: string; col: number; row: number;
  width: number; height: number; dataSource: string; config: Record<string, unknown>;
}

const WIDGET_TYPES: { type: WidgetType; label: string; icon: typeof BarChart3 }[] = [
  { type: 'kpi', label: 'KPI Card', icon: TrendingUp },
  { type: 'bar_chart', label: 'Bar Chart', icon: BarChart3 },
  { type: 'line_chart', label: 'Line Chart', icon: Activity },
  { type: 'table', label: 'Table', icon: Table2 },
  { type: 'counter', label: 'Counter', icon: Hash },
];

/* Widget data sources — demo data for visualization */
const SAMPLE_DATA: Record<string, number[]> = {
  'Workflow Runs': [42, 56, 38, 71, 63, 89, 74],
  'API Calls': [120, 145, 98, 167, 134, 201, 178],
  'Escalations': [3, 5, 2, 7, 4, 6, 3],
  'Cost ($)': [12, 18, 9, 24, 15, 31, 22],
  'Agents Active': [8, 8, 9, 9, 10, 10, 12],
  'Approvals': [5, 8, 3, 12, 7, 9, 6],
};

let widgetIdCounter = 0;
function newWidgetId() { return `w_${++widgetIdCounter}_${Date.now()}`; }

function KPIWidget({ widget }: { widget: Widget }) {
  const data = SAMPLE_DATA[widget.dataSource] || [0];
  const current = data[data.length - 1];
  const prev = data.length > 1 ? data[data.length - 2] : current;
  const change = prev > 0 ? Math.round(((current - prev) / prev) * 100) : 0;
  return (
    <div className="p-4 h-full flex flex-col justify-center">
      <p className="text-xs text-muted-foreground mb-1">{widget.title}</p>
      <p className="text-3xl font-bold">{current.toLocaleString()}</p>
      <p className={`text-xs mt-1 ${change >= 0 ? 'text-emerald-400' : 'text-red-400'}`}>
        {change >= 0 ? '+' : ''}{change}% from previous
      </p>
    </div>
  );
}

function BarChartWidget({ widget }: { widget: Widget }) {
  const data = SAMPLE_DATA[widget.dataSource] || [0];
  const max = Math.max(...data, 1);
  const labels = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].slice(0, data.length);
  return (
    <div className="p-4 h-full flex flex-col">
      <p className="text-xs text-muted-foreground mb-3">{widget.title}</p>
      <div className="flex-1 flex items-end gap-1.5">
        {data.map((v, i) => (
          <div key={i} className="flex-1 flex flex-col items-center gap-1">
            <div className="w-full bg-primary/80 rounded-t transition-all" style={{ height: `${(v / max) * 100}%`, minHeight: '4px' }} />
            <span className="text-[10px] text-muted-foreground">{labels[i]}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

function LineChartWidget({ widget }: { widget: Widget }) {
  const data = SAMPLE_DATA[widget.dataSource] || [0];
  const max = Math.max(...data, 1);
  const min = Math.min(...data, 0);
  const range = max - min || 1;
  const points = data.map((v, i) => `${(i / (data.length - 1)) * 100},${100 - ((v - min) / range) * 80 - 10}`).join(' ');
  return (
    <div className="p-4 h-full flex flex-col">
      <p className="text-xs text-muted-foreground mb-3">{widget.title}</p>
      <div className="flex-1">
        <svg viewBox="0 0 100 100" className="w-full h-full" preserveAspectRatio="none" role="img" aria-label={`Line chart for ${widget.title}`}>
          <polyline fill="none" stroke="hsl(var(--primary))" strokeWidth="2" points={points} />
          {data.map((v, i) => (
            <circle key={i} cx={(i / (data.length - 1)) * 100} cy={100 - ((v - min) / range) * 80 - 10} r="2" fill="hsl(var(--primary))" />
          ))}
        </svg>
      </div>
    </div>
  );
}

function TableWidget({ widget }: { widget: Widget }) {
  const data = SAMPLE_DATA[widget.dataSource] || [];
  const labels = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].slice(0, data.length);
  return (
    <div className="p-4 h-full flex flex-col">
      <p className="text-xs text-muted-foreground mb-3">{widget.title}</p>
      <div className="flex-1 overflow-auto">
        <table className="w-full text-sm" role="table">
          <thead><tr><th scope="col" className="text-left pb-2 text-xs">Day</th><th scope="col" className="text-right pb-2 text-xs">Value</th></tr></thead>
          <tbody>
            {labels.map((l, i) => (
              <tr key={i} className="border-t border-muted"><td className="py-1">{l}</td><td className="text-right py-1">{data[i]}</td></tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function CounterWidget({ widget }: { widget: Widget }) {
  const data = SAMPLE_DATA[widget.dataSource] || [0];
  const total = data.reduce((a, b) => a + b, 0);
  return (
    <div className="p-4 h-full flex flex-col items-center justify-center">
      <p className="text-xs text-muted-foreground mb-2">{widget.title}</p>
      <p className="text-5xl font-bold">{total.toLocaleString()}</p>
    </div>
  );
}

function renderWidget(widget: Widget) {
  switch (widget.type) {
    case 'kpi': return <KPIWidget widget={widget} />;
    case 'bar_chart': return <BarChartWidget widget={widget} />;
    case 'line_chart': return <LineChartWidget widget={widget} />;
    case 'table': return <TableWidget widget={widget} />;
    case 'counter': return <CounterWidget widget={widget} />;
    default: return <div className="p-4 text-sm text-muted-foreground">Unsupported widget type</div>;
  }
}

const STORAGE_KEY = 'stryda-dashboard-widgets';

function loadWidgets(): Widget[] {
  try { const raw = localStorage.getItem(STORAGE_KEY); return raw ? JSON.parse(raw) : []; } catch { return []; }
}
function saveWidgets(widgets: Widget[]) {
  try { localStorage.setItem(STORAGE_KEY, JSON.stringify(widgets)); } catch { /* ignore */ }
}

export default function DashboardBuilderPage() {
  const [widgets, setWidgets] = useState<Widget[]>(() => loadWidgets());
  const [showAddWidget, setShowAddWidget] = useState(false);
  const [editingWidget, setEditingWidget] = useState<string | null>(null);
  const [toast, setToast] = useState<{ type: 'success' | 'error'; message: string } | null>(null);
  const toastTimerRef = useRef<ReturnType<typeof setTimeout>>(undefined);
  const showToast = useCallback((type: 'success' | 'error', message: string) => {
    setToast({ type, message });
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    toastTimerRef.current = setTimeout(() => setToast(null), 3000);
  }, []);
  useEffect(() => () => { if (toastTimerRef.current) clearTimeout(toastTimerRef.current); }, []);

  // Persist widgets to localStorage
  useEffect(() => { saveWidgets(widgets); }, [widgets]);

  const addWidget = (type: WidgetType) => {
    const sources = Object.keys(SAMPLE_DATA);
    setWidgets(prev => [...prev, {
      id: newWidgetId(), type, title: `New ${type.replace('_', ' ')}`, col: 0,
      row: Math.max(0, ...prev.map(w => w.row)) + 1, width: type === 'kpi' || type === 'counter' ? 1 : 2,
      height: 1, dataSource: sources[0], config: {},
    }]);
    setShowAddWidget(false);
  };

  const removeWidget = (id: string) => setWidgets(prev => prev.filter(w => w.id !== id));

  const duplicateWidget = (id: string) => {
    const source = widgets.find(w => w.id === id);
    if (!source) return;
    setWidgets(prev => [...prev, {
      ...source,
      id: newWidgetId(),
      title: `${source.title} (copy)`,
      row: Math.max(0, ...prev.map(w => w.row)) + 1,
    }]);
  };

  const updateWidget = (id: string, updates: Partial<Widget>) =>
    setWidgets(prev => prev.map(w => w.id === id ? { ...w, ...updates } : w));

  // ── Export / Import ──
  const importInputRef = useRef<HTMLInputElement>(null);

  const handleExport = () => {
    const data = JSON.stringify(widgets, null, 2);
    const blob = new Blob([data], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'dashboard.json';
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleImport = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (ev) => {
      try {
        const parsed = JSON.parse(ev.target?.result as string);
        if (Array.isArray(parsed)) {
          // Re-assign IDs to avoid collisions
          const imported = parsed.map((w: Widget) => ({ ...w, id: newWidgetId() }));
          setWidgets(prev => [...prev, ...imported]);
        }
      } catch {
        if (import.meta.env.DEV) console.warn('[DashboardBuilder] Invalid JSON import');
        showToast('error', 'Invalid JSON file. Please check the format and try again.');
      }
    };
    reader.readAsText(file);
    // Reset so the same file can be imported again
    e.target.value = '';
  };

  // ── Escape to close panels ──
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (editingWidget) setEditingWidget(null);
        else if (showAddWidget) setShowAddWidget(false);
      }
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [editingWidget, showAddWidget]);

  return (
    <div className="p-4 sm:p-6 max-w-[1400px] mx-auto space-y-6">
      {toast && (
        <div role="alert" className={`fixed top-4 right-4 z-50 flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-medium shadow-lg animate-fade-in ${
          toast.type === 'error' ? 'bg-destructive/10 border border-destructive/20 text-destructive' : 'bg-primary/10 border border-primary/20 text-primary'
        }`}>
          {toast.message}
          <button onClick={() => setToast(null)} className="ml-2 opacity-60 hover:opacity-100" aria-label="Dismiss">&times;</button>
        </div>
      )}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-primary/10 flex items-center justify-center shrink-0">
            <BarChart3 size={20} className="text-primary" aria-hidden="true" />
          </div>
          <div>
            <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-foreground">Dashboard Builder</h1>
            <p className="text-xs sm:text-sm text-muted-foreground">Create custom dashboards with charts and widgets</p>
          </div>
        </div>
        <div className="flex gap-2 flex-wrap">
          {widgets.length > 0 && (
            <Button size="sm" variant="outline" onClick={handleExport} className="rounded-lg"><Download size={14} className="mr-1.5" aria-hidden="true" /> Export</Button>
          )}
          <Button size="sm" variant="outline" onClick={() => importInputRef.current?.click()} className="rounded-lg"><Upload size={14} className="mr-1.5" aria-hidden="true" /> Import</Button>
          <input ref={importInputRef} type="file" accept=".json" aria-label="Import dashboard JSON file" className="hidden" onChange={handleImport} />
          <Button size="sm" onClick={() => setShowAddWidget(!showAddWidget)} className="rounded-lg"><Plus size={14} className="mr-1.5" aria-hidden="true" /> Add Widget</Button>
        </div>
      </div>

      {showAddWidget && (
        <Card className="p-5 border-dashed border-2 rounded-xl">
          <p className="text-sm font-semibold text-foreground mb-3">Choose Widget Type</p>
          <div className="flex gap-3 flex-wrap">
            {WIDGET_TYPES.map(wt => (
              <button key={wt.type} onClick={() => addWidget(wt.type)} aria-label={`Add ${wt.label} widget`}
                className="flex flex-col items-center gap-2 p-4 border rounded-xl hover:bg-muted/50 hover:shadow-sm hover:-translate-y-0.5 transition-all duration-200 w-28">
                <div className="w-9 h-9 rounded-lg bg-primary/10 flex items-center justify-center">
                  <wt.icon size={18} className="text-primary" aria-hidden="true" />
                </div>
                <span className="text-xs font-medium">{wt.label}</span>
              </button>
            ))}
          </div>
        </Card>
      )}

      {/* Widget grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 auto-rows-[200px]">
        {widgets.map(w => (
          <Card key={w.id} className={`relative group overflow-hidden rounded-xl hover:shadow-md transition-all duration-200 ${w.width === 2 ? 'sm:col-span-2' : ''} ${w.width === 3 ? 'sm:col-span-2 lg:col-span-3' : ''}`}>
            {/* Toolbar on hover */}
            <div className="absolute top-2 right-2 z-10 flex gap-1 opacity-0 group-hover:opacity-100 transition-opacity">
              <button onClick={() => duplicateWidget(w.id)} title="Duplicate widget" aria-label={`Duplicate widget ${w.title}`}
                className="p-1.5 rounded-lg bg-muted/80 hover:bg-muted transition-colors"><Copy size={12} aria-hidden="true" /></button>
              <button onClick={() => setEditingWidget(editingWidget === w.id ? null : w.id)} title="Configure widget" aria-label={`Configure widget ${w.title}`}
                className="p-1.5 rounded-lg bg-muted/80 hover:bg-muted transition-colors"><Settings size={12} aria-hidden="true" /></button>
              <button onClick={() => removeWidget(w.id)} title="Remove widget" aria-label={`Remove widget ${w.title}`}
                className="p-1.5 rounded-lg bg-muted/80 hover:bg-destructive/20 hover:text-destructive transition-colors"><Trash2 size={12} aria-hidden="true" /></button>
            </div>

            {/* Edit panel */}
            {editingWidget === w.id && (
              <div role="dialog" aria-label={`Configure ${w.title}`} className="absolute inset-0 bg-background/95 backdrop-blur-sm z-20 p-4 space-y-3 overflow-auto rounded-xl">
                <div className="flex items-center justify-between">
                  <span className="text-sm font-semibold">Configure Widget</span>
                  <button onClick={() => setEditingWidget(null)} aria-label="Close widget configuration" className="w-6 h-6 rounded-md flex items-center justify-center hover:bg-muted transition-colors"><X size={14} aria-hidden="true" /></button>
                </div>
                <div>
                  <label className="text-xs text-muted-foreground">Title</label>
                  <Input value={w.title} onChange={e => updateWidget(w.id, { title: e.target.value })} aria-label="Widget title" className="h-8 mt-1" />
                </div>
                <div>
                  <label className="text-xs text-muted-foreground">Data Source</label>
                  <select value={w.dataSource} onChange={e => updateWidget(w.id, { dataSource: e.target.value })} aria-label="Widget data source"
                    className="w-full h-8 mt-1 rounded border bg-background px-2 text-sm">
                    {Object.keys(SAMPLE_DATA).map(s => <option key={s} value={s}>{s}</option>)}
                  </select>
                </div>
                <div>
                  <label className="text-xs text-muted-foreground">Width (columns)</label>
                  <select value={w.width} onChange={e => updateWidget(w.id, { width: Number(e.target.value) })} aria-label="Widget width in columns"
                    className="w-full h-8 mt-1 rounded border bg-background px-2 text-sm">
                    <option value={1}>1</option><option value={2}>2</option><option value={3}>3</option>
                  </select>
                </div>
              </div>
            )}

            {renderWidget(w)}
          </Card>
        ))}
      </div>

      {widgets.length === 0 && (
        <div className="flex flex-col items-center justify-center py-20 text-muted-foreground">
          <div className="w-16 h-16 rounded-2xl bg-muted/50 flex items-center justify-center mb-4">
            <BarChart3 size={32} className="opacity-40" aria-hidden="true" />
          </div>
          <p className="text-sm font-medium text-foreground">No widgets yet</p>
          <p className="text-xs mt-1 max-w-xs mx-auto text-center mb-4">Build custom dashboards with charts, stats, and tables. Visualize workflow runs, costs, approval rates, and more.</p>
          <div className="flex gap-2">
            <Button size="sm" onClick={() => setShowAddWidget(true)} className="gap-1.5">
              <Plus size={14} aria-hidden="true" /> Add Widget
            </Button>
            <Button size="sm" variant="outline" onClick={() => {
              const quickStart: Widget[] = [
                { id: newWidgetId(), type: 'kpi', title: 'Workflow Runs', col: 0, row: 0, width: 1, height: 1, dataSource: 'Workflow Runs', config: {} },
                { id: newWidgetId(), type: 'kpi', title: 'Active Agents', col: 1, row: 0, width: 1, height: 1, dataSource: 'Agents Active', config: {} },
                { id: newWidgetId(), type: 'kpi', title: 'Cost Today', col: 2, row: 0, width: 1, height: 1, dataSource: 'Cost ($)', config: {} },
                { id: newWidgetId(), type: 'bar_chart', title: 'Weekly Runs', col: 0, row: 1, width: 2, height: 1, dataSource: 'Workflow Runs', config: {} },
                { id: newWidgetId(), type: 'line_chart', title: 'API Usage', col: 2, row: 1, width: 1, height: 1, dataSource: 'API Calls', config: {} },
              ];
              setWidgets(quickStart);
              showToast('success', 'Quick-start dashboard created');
            }} className="gap-1.5">
              <Save size={14} aria-hidden="true" /> Quick Start
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
