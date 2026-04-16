import { useState, useEffect, useCallback } from 'react';
import {
  Layers, Search, Plus, Shield, AlertTriangle, Bot, GitBranch,
  MessageSquare, Check, X, Loader2, Trash2,
} from 'lucide-react';
import { Button } from '../components/ui/button';
import { Card, CardContent } from '../components/ui/card';
import { Badge } from '../components/ui/badge';
import { Input } from '../components/ui/input';
import { cn } from '../lib/utils';
import { authedFetch } from '../lib/authedFetch';
import { toast } from '../hooks/useToast';
import { usePageTitle } from '../hooks/usePageTitle';

/* ── Types ── */

interface AISystem {
  id: string;
  name: string;
  system_type: string;
  model: string;
  risk_level: string;
  owner: string;
  status: string;
  has_guardrails: boolean;
  has_approval: boolean;
  has_budget: boolean;
  last_active: string;
  created_at: string;
}

const TYPE_ICON: Record<string, React.ElementType> = {
  workflow: GitBranch,
  agent: Bot,
  chatbot: MessageSquare,
};

const RISK_COLOR: Record<string, string> = {
  critical: 'bg-red-500/10 text-red-600 dark:text-red-400 border-red-500/20',
  high: 'bg-amber-500/10 text-amber-600 dark:text-amber-400 border-amber-500/20',
  medium: 'bg-blue-500/10 text-blue-600 dark:text-blue-400 border-blue-500/20',
  low: 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/20',
};

/* ── Register Modal ── */

function RegisterModal({ onClose, onCreated }: { onClose: () => void; onCreated: () => void }) {
  const [name, setName] = useState('');
  const [systemType, setSystemType] = useState('agent');
  const [model, setModel] = useState('claude-3-5-sonnet');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const handleCreate = async () => {
    if (!name.trim()) { setError('System name is required'); return; }
    setError('');
    setSaving(true);
    try {
      await authedFetch<Record<string, unknown>>('/api/governance/registry', {
        method: 'POST',
        body: JSON.stringify({
          name: name.trim(),
          system_type: systemType,
          model,
          risk_level: 'medium',
          status: 'active',
        }),
      });
      toast({ title: 'AI system registered', description: name.trim(), variant: 'success' });
      onCreated();
      onClose();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center">
      <div className="absolute inset-0 bg-black/50" onClick={onClose} />
      <div className="relative bg-card border border-border rounded-2xl shadow-xl w-full max-w-md mx-4 p-6 space-y-4">
        <div className="flex items-center justify-between">
          <h2 className="text-lg font-semibold">Register AI System</h2>
          <button onClick={onClose} className="text-muted-foreground hover:text-foreground"><X size={18} /></button>
        </div>
        {error && <p className="text-sm text-red-500 bg-red-500/10 rounded-lg px-3 py-2">{error}</p>}
        <div className="space-y-3">
          <div>
            <label className="text-sm font-medium mb-1 block">System Name</label>
            <Input value={name} onChange={e => setName(e.target.value)} placeholder="e.g. Customer Support Agent" />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="text-sm font-medium mb-1 block">Type</label>
              <select value={systemType} onChange={e => setSystemType(e.target.value)}
                className="w-full rounded-md border border-border bg-background px-3 py-2 text-sm">
                <option value="agent">Agent</option>
                <option value="workflow">Workflow</option>
                <option value="chatbot">Chatbot</option>
              </select>
            </div>
            <div>
              <label className="text-sm font-medium mb-1 block">Model</label>
              <select value={model} onChange={e => setModel(e.target.value)}
                className="w-full rounded-md border border-border bg-background px-3 py-2 text-sm">
                <option value="claude-3-5-sonnet">Claude 3.5 Sonnet</option>
                <option value="claude-3-opus">Claude 3 Opus</option>
                <option value="gpt-4o">GPT-4o</option>
                <option value="gpt-4o-mini">GPT-4o mini</option>
                <option value="gemini-pro">Gemini Pro</option>
              </select>
            </div>
          </div>
        </div>
        <div className="flex justify-end gap-3 pt-2">
          <Button variant="outline" onClick={onClose}>Cancel</Button>
          <Button onClick={handleCreate} disabled={saving} className="gap-2">
            {saving ? <Loader2 size={14} className="animate-spin" /> : <Plus size={14} />}
            Register
          </Button>
        </div>
      </div>
    </div>
  );
}

/* ── Main Component ── */

export default function AiRegistryPage() {
  usePageTitle('AI Registry');
  const [systems, setSystems] = useState<AISystem[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [typeFilter, setTypeFilter] = useState<string>('all');
  const [riskFilter, setRiskFilter] = useState<string>('all');
  const [showRegister, setShowRegister] = useState(false);

  const fetchSystems = useCallback(async () => {
    try {
      const data = await authedFetch<{ systems: AISystem[] } | AISystem[]>('/api/governance/registry');
      const list = Array.isArray(data) ? data : (data as { systems: AISystem[] })?.systems ?? [];
      setSystems(list);
    } catch (e) {
      console.error('Failed to load registry:', e);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { fetchSystems(); }, [fetchSystems]);

  const handleDelete = async (id: string) => {
    try {
      await authedFetch(`/api/governance/registry/${id}`, { method: 'DELETE' });
      setSystems(prev => prev.filter(s => s.id !== id));
      toast({ title: 'AI system removed', variant: 'default' });
    } catch (e) {
      console.error('Failed to delete system:', e);
      toast({ title: 'Failed to remove system', variant: 'destructive' });
    }
  };

  const filtered = systems.filter(s => {
    if (search && !s.name.toLowerCase().includes(search.toLowerCase()) && !(s.model || '').toLowerCase().includes(search.toLowerCase())) return false;
    if (typeFilter !== 'all' && s.system_type !== typeFilter) return false;
    if (riskFilter !== 'all' && s.risk_level !== riskFilter) return false;
    return true;
  });

  const highRisk = systems.filter(s => s.risk_level === 'critical' || s.risk_level === 'high').length;
  const withGuardrails = systems.filter(s => s.has_guardrails).length;
  const withApprovals = systems.filter(s => s.has_approval).length;

  if (loading) {
    return (
      <div className="flex items-center justify-center h-96">
        <Loader2 size={24} className="animate-spin text-muted-foreground" />
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-4 sm:gap-6 p-4 sm:p-6 max-w-7xl mx-auto animate-fade-in">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-3">
          <div className="p-2 rounded-lg bg-indigo-500/10">
            <Layers className="h-6 w-6 text-indigo-600 dark:text-indigo-400" />
          </div>
          <div>
            <h1 className="text-2xl font-bold tracking-tight">AI Registry</h1>
            <p className="text-sm text-muted-foreground">Catalog, classify, and track all AI systems in your organization</p>
          </div>
        </div>
        <Button className="gap-2" onClick={() => setShowRegister(true)}>
          <Plus className="h-4 w-4" />
          Register System
        </Button>
      </div>

      {/* Stats */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <Card><CardContent className="p-5 flex items-center gap-4">
          <div className="p-2.5 rounded-lg bg-indigo-500/10"><Layers className="h-5 w-5 text-indigo-600 dark:text-indigo-400" /></div>
          <div><p className="text-sm text-muted-foreground">Total Systems</p><p className="text-2xl font-semibold">{systems.length}</p></div>
        </CardContent></Card>
        <Card><CardContent className="p-5 flex items-center gap-4">
          <div className="p-2.5 rounded-lg bg-red-500/10"><AlertTriangle className="h-5 w-5 text-red-600 dark:text-red-400" /></div>
          <div><p className="text-sm text-muted-foreground">High Risk</p><p className="text-2xl font-semibold">{highRisk}</p></div>
        </CardContent></Card>
        <Card><CardContent className="p-5 flex items-center gap-4">
          <div className="p-2.5 rounded-lg bg-emerald-500/10"><Shield className="h-5 w-5 text-emerald-600 dark:text-emerald-400" /></div>
          <div><p className="text-sm text-muted-foreground">With Guardrails</p><p className="text-2xl font-semibold">{withGuardrails}</p></div>
        </CardContent></Card>
        <Card><CardContent className="p-5 flex items-center gap-4">
          <div className="p-2.5 rounded-lg bg-blue-500/10"><Check className="h-5 w-5 text-blue-600 dark:text-blue-400" /></div>
          <div><p className="text-sm text-muted-foreground">With Approvals</p><p className="text-2xl font-semibold">{withApprovals}</p></div>
        </CardContent></Card>
      </div>

      {/* Search & Filters */}
      <div className="flex flex-col sm:flex-row gap-3">
        <div className="relative flex-1">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
          <Input placeholder="Search by name, owner, or model..." value={search} onChange={e => setSearch(e.target.value)} className="pl-9" />
        </div>
        <select value={typeFilter} onChange={e => setTypeFilter(e.target.value)}
          className="rounded-md border border-border bg-background px-3 py-2 text-sm min-w-[130px]">
          <option value="all">All Types</option>
          <option value="agent">Agents</option>
          <option value="workflow">Workflows</option>
          <option value="chatbot">Chatbots</option>
        </select>
        <select value={riskFilter} onChange={e => setRiskFilter(e.target.value)}
          className="rounded-md border border-border bg-background px-3 py-2 text-sm min-w-[140px]">
          <option value="all">All Risk Levels</option>
          <option value="critical">Critical</option>
          <option value="high">High</option>
          <option value="medium">Medium</option>
          <option value="low">Low</option>
        </select>
      </div>

      {/* Systems Table */}
      <Card>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b bg-muted/50">
                <th className="text-left font-medium text-muted-foreground px-4 py-3">SYSTEM</th>
                <th className="text-left font-medium text-muted-foreground px-4 py-3">TYPE</th>
                <th className="text-left font-medium text-muted-foreground px-4 py-3">MODEL</th>
                <th className="text-left font-medium text-muted-foreground px-4 py-3">RISK</th>
                <th className="text-left font-medium text-muted-foreground px-4 py-3">OWNER</th>
                <th className="text-left font-medium text-muted-foreground px-4 py-3">CONTROLS</th>
                <th className="text-left font-medium text-muted-foreground px-4 py-3">LAST ACTIVE</th>
                <th className="text-right font-medium text-muted-foreground px-4 py-3 w-16"></th>
              </tr>
            </thead>
            <tbody>
              {filtered.length === 0 && (
                <tr>
                  <td colSpan={8} className="text-center py-12 text-muted-foreground">
                    <Layers className="h-8 w-8 mx-auto mb-2 opacity-30" />
                    <p className="font-medium text-foreground">
                      {systems.length === 0 ? 'No AI systems registered yet' : 'No systems match your filters'}
                    </p>
                    <p className="text-xs mt-1 max-w-sm mx-auto">
                      {systems.length === 0
                        ? 'Register your AI agents, workflows, and chatbots to start governing them with policies, budgets, and approval gates.'
                        : 'Try adjusting your search or filter criteria.'}
                    </p>
                    {systems.length === 0 && (
                      <div className="flex items-center justify-center gap-2 mt-4">
                        <button onClick={() => setShowRegister(true)} className="px-3 py-1.5 text-xs font-medium bg-primary text-primary-foreground rounded-lg hover:bg-primary/90 transition-colors">
                          Register System
                        </button>
                        <a href="/connections/setup" className="px-3 py-1.5 text-xs font-medium border border-border text-muted-foreground rounded-lg hover:text-foreground hover:border-foreground/20 transition-colors">
                          Connect Platform
                        </a>
                      </div>
                    )}
                  </td>
                </tr>
              )}
              {filtered.map(sys => {
                const TypeIcon = TYPE_ICON[sys.system_type] || Bot;
                return (
                  <tr key={sys.id} className="border-b last:border-b-0 hover:bg-muted/30 transition-colors">
                    <td className="px-4 py-3.5">
                      <div className="flex items-center gap-2.5">
                        <div className="h-8 w-8 rounded-lg bg-muted/50 flex items-center justify-center">
                          <TypeIcon className="h-4 w-4 text-muted-foreground" />
                        </div>
                        <span className="font-medium">{sys.name}</span>
                      </div>
                    </td>
                    <td className="px-4 py-3.5 capitalize text-muted-foreground">{sys.system_type}</td>
                    <td className="px-4 py-3.5 text-muted-foreground font-mono text-xs">{sys.model || '—'}</td>
                    <td className="px-4 py-3.5">
                      <span className={cn('text-xs font-medium px-2 py-0.5 rounded-full border capitalize', RISK_COLOR[sys.risk_level] || RISK_COLOR.medium)}>
                        {sys.risk_level}
                      </span>
                    </td>
                    <td className="px-4 py-3.5 text-muted-foreground">{sys.owner || '—'}</td>
                    <td className="px-4 py-3.5">
                      <div className="flex gap-1.5">
                        {sys.has_guardrails && <Badge variant="outline" className="text-[10px] py-0">Guardrails</Badge>}
                        {sys.has_approval && <Badge variant="outline" className="text-[10px] py-0">Approval</Badge>}
                        {sys.has_budget && <Badge variant="outline" className="text-[10px] py-0">Budget</Badge>}
                        {!sys.has_guardrails && !sys.has_approval && !sys.has_budget && <span className="text-xs text-muted-foreground">None</span>}
                      </div>
                    </td>
                    <td className="px-4 py-3.5 text-xs text-muted-foreground">
                      {sys.last_active ? new Date(sys.last_active).toLocaleDateString() : '—'}
                    </td>
                    <td className="px-4 py-3.5 text-right">
                      <Button variant="ghost" size="icon" className="h-7 w-7 text-destructive hover:text-destructive"
                        onClick={() => handleDelete(sys.id)}>
                        <Trash2 size={14} />
                      </Button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </Card>

      {showRegister && <RegisterModal onClose={() => setShowRegister(false)} onCreated={fetchSystems} />}
    </div>
  );
}
