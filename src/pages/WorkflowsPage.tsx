import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { GitBranch, Plus, Play, Shield, Trash2, ArrowRight, Loader2, Search, Copy, Sparkles } from 'lucide-react';
import AICopilot from '../components/workflow/AICopilot';
import { guardDemo } from '../lib/demoGuard';
import { useApi } from '../api/useApi';
import type { WorkflowOut } from '../api/client';
import { Button } from '../components/ui/button';
import { Badge } from '../components/ui/badge';
import { Input } from '../components/ui/input';
import { Textarea } from '../components/ui/textarea';

export default function WorkflowsPage() {
  const [items, setItems] = useState<WorkflowOut[]>([]);
  const [loading, setLoading] = useState(true);
  const [showCreate, setShowCreate] = useState(false);
  const [creating, setCreating] = useState(false);
  const [runningId, setRunningId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [duplicatingId, setDuplicatingId] = useState<string | null>(null);
  const [newName, setNewName] = useState('');
  const [newDesc, setNewDesc] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [showCopilot, setShowCopilot] = useState(false);
  const navigate = useNavigate();
  const api = useApi();

  const fetchAll = () => {
    setLoading(true);
    api.workflows.list().then(setItems).finally(() => setLoading(false));
  };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { fetchAll(); }, []);

  // Filter workflows locally by search query
  const filteredItems = searchQuery.trim()
    ? items.filter(w =>
        w.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
        (w.description || '').toLowerCase().includes(searchQuery.toLowerCase())
      )
    : items;

  const handleDuplicate = async (id: string, e: React.MouseEvent) => {
    e.stopPropagation();
    if (!guardDemo('create workflows')) return;
    setDuplicatingId(id);
    try {
      const wf = items.find(w => w.id === id);
      if (wf) {
        await api.workflows.create({
          name: `${wf.name} (copy)`,
          description: wf.description,
          canvas_data: wf.canvas_data,
        });
        fetchAll();
      }
    } finally { setDuplicatingId(null); }
  };

  const handleCreate = async () => {
    if (!guardDemo('create workflows')) return;
    if (!newName.trim()) return;
    setCreating(true);
    try {
      const wf = await api.workflows.create({ name: newName, description: newDesc, canvas_data: { nodes: [], edges: [] } });
      setShowCreate(false); setNewName(''); setNewDesc('');
      navigate(`/workflows/${wf.id}`);
    } finally { setCreating(false); }
  };

  const handleRun = async (id: string, e: React.MouseEvent) => {
    e.stopPropagation();
    if (!guardDemo('run workflows')) return;
    setRunningId(id);
    try { await api.workflows.run(id); fetchAll(); } finally { setRunningId(null); }
  };

  const handleDeleteClick = (id: string, e: React.MouseEvent) => {
    e.stopPropagation();
    setConfirmDeleteId(id);
  };

  const handleCopilotGenerate = async (canvas: { nodes: unknown[]; edges: unknown[] }, name: string, description: string) => {
    if (!guardDemo('create workflows')) return;
    try {
      const wf = await api.workflows.create({
        name,
        description,
        canvas_data: canvas as WorkflowOut['canvas_data'],
      });
      setShowCopilot(false);
      navigate(`/workflows/${wf.id}`);
    } catch (e) {
      if (import.meta.env.DEV) console.error('Failed to create from copilot:', e);
    }
  };

  const handleDeleteConfirm = async () => {
    if (!guardDemo('delete workflows')) return;
    if (!confirmDeleteId) return;
    setDeletingId(confirmDeleteId);
    setConfirmDeleteId(null);
    try { await api.workflows.delete(confirmDeleteId); fetchAll(); } finally { setDeletingId(null); }
  };

  return (
    <div className="p-8 lg:p-12 max-w-6xl mx-auto animate-fade-in">
      <div className="flex items-center justify-between mb-6">
        <div>
          <h1 className="text-3xl font-semibold tracking-tight">Workflows</h1>
          <p className="text-muted-foreground mt-1">Build, deploy, and manage your AI agent workflows</p>
        </div>
        <div className="flex items-center gap-2">
          <Button variant="outline" onClick={() => { if (!guardDemo('use AI Copilot')) return; setShowCopilot(true); }} className="gap-1.5">
            <Sparkles size={14} className="text-violet-400" /> AI Copilot
          </Button>
          <Button onClick={() => setShowCreate(true)}><Plus size={14} /> New workflow</Button>
        </div>
      </div>

      {/* Search bar */}
      <div className="relative mb-8">
        <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
        <Input
          value={searchQuery}
          onChange={e => setSearchQuery(e.target.value)}
          placeholder="Search workflows by name or description..."
          className="pl-9"
        />
      </div>

      {/* Create dialog */}
      {showCreate && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50">
          <div className="bg-card border border-border rounded-xl shadow-2xl w-full max-w-md mx-4">
            <div className="p-6">
              <h2 className="text-lg font-semibold mb-4">New workflow</h2>
              <div className="space-y-3">
                <Input value={newName} onChange={e => setNewName(e.target.value)} placeholder="Workflow name" autoFocus />
                <Textarea value={newDesc} onChange={e => setNewDesc(e.target.value)} placeholder="Description (optional)" rows={2} />
              </div>
              <div className="flex gap-2 mt-5">
                <Button onClick={handleCreate} disabled={creating || !newName.trim()} className="flex-1">
                  {creating ? <><Loader2 size={14} className="animate-spin" /> Creating...</> : 'Create'}
                </Button>
                <Button variant="outline" onClick={() => setShowCreate(false)} disabled={creating} className="flex-1">Cancel</Button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Delete confirmation dialog */}
      {confirmDeleteId && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50" onClick={() => setConfirmDeleteId(null)}>
          <div className="bg-card border border-border rounded-xl shadow-2xl w-full max-w-sm mx-4" onClick={e => e.stopPropagation()}>
            <div className="p-6">
              <div className="flex items-center gap-3 mb-4">
                <div className="w-10 h-10 rounded-full bg-destructive/10 flex items-center justify-center">
                  <Trash2 size={18} className="text-destructive" />
                </div>
                <div>
                  <h2 className="text-lg font-semibold">Delete workflow</h2>
                  <p className="text-xs text-muted-foreground">
                    {items.find(w => w.id === confirmDeleteId)?.name || 'This workflow'}
                  </p>
                </div>
              </div>
              <p className="text-sm text-muted-foreground mb-5">
                Are you sure you want to delete this workflow? This will also delete all run history and cannot be undone.
              </p>
              <div className="flex gap-2">
                <Button variant="destructive" onClick={handleDeleteConfirm} className="flex-1">
                  <Trash2 size={14} /> Delete
                </Button>
                <Button variant="outline" onClick={() => setConfirmDeleteId(null)} className="flex-1">Cancel</Button>
              </div>
            </div>
          </div>
        </div>
      )}

      {loading ? (
        <div className="flex justify-center py-20"><Loader2 size={20} className="animate-spin text-muted-foreground" /></div>
      ) : items.length === 0 ? (
        <div className="text-center py-20">
          <GitBranch size={28} className="text-muted-foreground/30 mx-auto mb-4" />
          <h3 className="text-lg font-semibold mb-2">No workflows yet</h3>
          <p className="text-sm text-muted-foreground mb-6 max-w-sm mx-auto">Create your first AI agent workflow or start from a template</p>
          <div className="flex gap-3 justify-center">
            <Button onClick={() => setShowCreate(true)}><Plus size={14} /> Create workflow</Button>
            <Button variant="outline" onClick={() => navigate('/templates')}>Browse templates <ArrowRight size={12} /></Button>
          </div>
        </div>
      ) : (
        <div className="space-y-0">
          {/* Table header */}
          <div className="grid grid-cols-12 gap-4 px-4 py-2 text-xs text-muted-foreground uppercase tracking-widest font-medium border-b border-border">
            <div className="col-span-5">Name</div>
            <div className="col-span-2">Status</div>
            <div className="col-span-2">Nodes</div>
            <div className="col-span-1">Budget</div>
            <div className="col-span-2 text-right">Actions</div>
          </div>
          {filteredItems.map((wf, i) => {
            const nodes = wf.canvas_data?.nodes || [];
            const nodeCount = nodes.length;
            const aiCount = nodes.filter((n: any) => n.data && ['ai_action', 'ai_decision', 'ai_transform'].includes(n.data.type)).length;
            const hitlCount = nodes.filter((n: any) => n.data?.requiresApproval).length;
            return (
              <div
                key={wf.id}
                onClick={() => navigate(`/workflows/${wf.id}`)}
                className="grid grid-cols-12 gap-4 px-4 py-4 border-b border-border hover:bg-accent/50 cursor-pointer transition-colors animate-fade-in"
                style={{ animationDelay: `${i * 30}ms` }}
              >
                <div className="col-span-5 min-w-0">
                  <p className="text-sm font-medium truncate">{wf.name}</p>
                  <p className="text-xs text-muted-foreground truncate mt-0.5">{wf.description || 'No description'}</p>
                </div>
                <div className="col-span-2 flex items-center">
                  <Badge variant={wf.is_active ? 'success' : 'secondary'}>{wf.is_active ? 'Active' : 'Draft'}</Badge>
                </div>
                <div className="col-span-2 flex items-center gap-2 text-xs text-muted-foreground">
                  <span>{nodeCount} nodes</span>
                  {aiCount > 0 && <span className="text-foreground/60">{aiCount} AI</span>}
                  {hitlCount > 0 && <span className="flex items-center gap-0.5"><Shield size={10} /> {hitlCount}</span>}
                </div>
                <div className="col-span-1 flex items-center text-xs text-muted-foreground font-mono">
                  ${wf.budget_limit_per_run.toFixed(2)}
                </div>
                <div className="col-span-2 flex items-center justify-end gap-1">
                  <Button variant="ghost" size="sm" onClick={(e) => handleRun(wf.id, e)} disabled={runningId === wf.id}>
                    {runningId === wf.id ? <Loader2 size={12} className="animate-spin" /> : <Play size={12} />}
                  </Button>
                  <Button variant="ghost" size="sm" onClick={(e) => handleDuplicate(wf.id, e)} disabled={duplicatingId === wf.id} className="text-muted-foreground hover:text-foreground" title="Duplicate">
                    {duplicatingId === wf.id ? <Loader2 size={12} className="animate-spin" /> : <Copy size={12} />}
                  </Button>
                  <Button variant="ghost" size="sm" onClick={(e) => handleDeleteClick(wf.id, e)} disabled={deletingId === wf.id} className="text-muted-foreground hover:text-destructive" title="Delete">
                    {deletingId === wf.id ? <Loader2 size={12} className="animate-spin" /> : <Trash2 size={12} />}
                  </Button>
                </div>
              </div>
            );
          })}
        </div>
      )}
      {/* AI Copilot modal */}
      {showCopilot && (
        <AICopilot
          onGenerate={handleCopilotGenerate}
          onClose={() => setShowCopilot(false)}
        />
      )}
    </div>
  );
}
