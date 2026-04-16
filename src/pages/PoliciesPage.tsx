import { useState, useEffect, useCallback } from 'react';
import {
  Plus, Search, Shield, ShieldCheck, AlertTriangle, Activity,
  Clock, Filter, MoreHorizontal, FileText, Ban, Pause, Bell,
  Skull, Eye, ChevronDown, X, Loader2, Trash2, Power,
} from 'lucide-react';
import { Card, CardContent } from '../components/ui/card';
import { Button } from '../components/ui/button';
import { Badge } from '../components/ui/badge';
import { Input } from '../components/ui/input';
import { cn } from '../lib/utils';
import { authedFetch } from '../lib/authedFetch';
import { toast } from '../hooks/useToast';
import { usePageTitle } from '../hooks/usePageTitle';

/* ── Types ── */

interface Policy {
  id: string;
  name: string;
  description: string;
  policy_type: string;
  severity: string;
  config: Record<string, unknown>;
  status: string;
  enforcement_action: string;
  scope: string;
  violation_count: number;
  created_at: string;
  updated_at: string;
}

type PolicyType = 'approval' | 'cost_limit' | 'pii_handling' | 'content_filter' | 'rate_limit' | 'timeout';

const POLICY_TYPE_LABELS: Record<string, string> = {
  approval: 'Approval',
  cost_limit: 'Cost Limit',
  pii_handling: 'PII Handling',
  content_filter: 'Content Filter',
  rate_limit: 'Rate Limit',
  timeout: 'Timeout',
};

const TYPE_BADGE_VARIANT: Record<string, 'default' | 'secondary' | 'outline' | 'destructive' | 'info' | 'success' | 'warning'> = {
  approval: 'info',
  cost_limit: 'warning',
  pii_handling: 'destructive',
  content_filter: 'success',
  rate_limit: 'secondary',
  timeout: 'outline',
};

const ENFORCEMENT_CONFIG: Record<string, { icon: typeof Ban; label: string; className: string }> = {
  block: { icon: Ban, label: 'Block', className: 'text-red-600 dark:text-red-400' },
  pause: { icon: Pause, label: 'Pause', className: 'text-amber-600 dark:text-amber-400' },
  alert: { icon: Bell, label: 'Alert', className: 'text-blue-600 dark:text-blue-400' },
  log: { icon: Eye, label: 'Log', className: 'text-zinc-600 dark:text-zinc-400' },
};

const STATUS_STYLES: Record<string, string> = {
  active: 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 border-emerald-500/30',
  draft: 'bg-gray-500/10 text-gray-600 dark:text-gray-400 border-gray-500/30',
  disabled: 'bg-red-500/10 text-red-600 dark:text-red-400 border-red-500/30',
};

const SEVERITY_STYLES: Record<string, string> = {
  critical: 'text-red-600 dark:text-red-400',
  high: 'text-orange-600 dark:text-orange-400',
  medium: 'text-amber-600 dark:text-amber-400',
  low: 'text-blue-600 dark:text-blue-400',
};

/* ── Create Policy Modal ── */

function CreatePolicyModal({ onClose, onCreated }: { onClose: () => void; onCreated: () => void }) {
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [policyType, setPolicyType] = useState<string>('cost_limit');
  const [severity, setSeverity] = useState('medium');
  const [enforcement, setEnforcement] = useState('block');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const handleCreate = async () => {
    if (!name.trim()) { setError('Policy name is required'); return; }
    setSaving(true);
    setError('');
    try {
      const res = await authedFetch<Record<string, unknown>>('/api/governance/policies', {
        method: 'POST',
        body: JSON.stringify({
          name: name.trim(),
          description,
          policy_type: policyType,
          severity,
          enforcement_action: enforcement,
          config: {},
          status: 'active',
          scope: 'all',
        }),
      });
      if (res && !res.error) {
        toast({ title: 'Policy created', description: name.trim(), variant: 'success' });
        onCreated();
        onClose();
      } else {
        setError(String(res?.error || res?.detail || 'Failed to create policy'));
      }
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center" role="dialog" aria-modal="true" aria-labelledby="create-policy-title">
      <div className="absolute inset-0 bg-black/50" onClick={onClose} aria-hidden="true" />
      <div className="relative bg-card border border-border rounded-2xl shadow-xl w-full max-w-lg mx-4 p-6 space-y-5">
        <div className="flex items-center justify-between">
          <h2 id="create-policy-title" className="text-lg font-semibold">Create Policy</h2>
          <button onClick={onClose} className="text-muted-foreground hover:text-foreground" aria-label="Close dialog"><X size={18} /></button>
        </div>

        {error && <p role="alert" className="text-sm text-red-500 bg-red-500/10 rounded-lg px-3 py-2">{error}</p>}

        <div className="space-y-4">
          <div>
            <label className="text-sm font-medium text-foreground mb-1 block">Policy Name</label>
            <Input value={name} onChange={e => setName(e.target.value)} placeholder="e.g. Cost Limit per Run" />
          </div>
          <div>
            <label className="text-sm font-medium text-foreground mb-1 block">Description</label>
            <Input value={description} onChange={e => setDescription(e.target.value)} placeholder="What this policy enforces..." />
          </div>
          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className="text-sm font-medium text-foreground mb-1 block">Type</label>
              <select value={policyType} onChange={e => setPolicyType(e.target.value)}
                className="w-full rounded-md border border-border bg-background px-3 py-2 text-sm">
                {Object.entries(POLICY_TYPE_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
              </select>
            </div>
            <div>
              <label className="text-sm font-medium text-foreground mb-1 block">Severity</label>
              <select value={severity} onChange={e => setSeverity(e.target.value)}
                className="w-full rounded-md border border-border bg-background px-3 py-2 text-sm">
                <option value="critical">Critical</option>
                <option value="high">High</option>
                <option value="medium">Medium</option>
                <option value="low">Low</option>
              </select>
            </div>
          </div>
          <div>
            <label className="text-sm font-medium text-foreground mb-1 block">Enforcement Action</label>
            <select value={enforcement} onChange={e => setEnforcement(e.target.value)}
              className="w-full rounded-md border border-border bg-background px-3 py-2 text-sm">
              <option value="block">Block — prevent action</option>
              <option value="pause">Pause — require approval</option>
              <option value="alert">Alert — notify but allow</option>
              <option value="log">Log — record only</option>
            </select>
          </div>
        </div>

        <div className="flex justify-end gap-3 pt-2">
          <Button variant="outline" onClick={onClose}>Cancel</Button>
          <Button onClick={handleCreate} disabled={saving} className="gap-2">
            {saving ? <Loader2 size={14} className="animate-spin" /> : <Plus size={14} />}
            Create Policy
          </Button>
        </div>
      </div>
    </div>
  );
}

/* ── Main Component ── */

export default function PoliciesPage() {
  usePageTitle('Policies');
  const [policies, setPolicies] = useState<Policy[]>([]);
  const [loading, setLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');
  const [typeFilter, setTypeFilter] = useState<string>('All');
  const [statusFilter, setStatusFilter] = useState<string>('All');
  const [showTypeDropdown, setShowTypeDropdown] = useState(false);
  const [showStatusDropdown, setShowStatusDropdown] = useState(false);
  const [showCreateModal, setShowCreateModal] = useState(false);

  const allTypes = ['All', ...Object.keys(POLICY_TYPE_LABELS)];
  const allStatuses = ['All', 'active', 'draft', 'disabled'];

  const fetchPolicies = useCallback(async () => {
    try {
      const data = await authedFetch<Policy[] | { policies: Policy[] }>('/api/governance/policies');
      const list = Array.isArray(data) ? data : (data as { policies: Policy[] })?.policies ?? [];
      setPolicies(list);
    } catch (e) {
      console.error('Failed to load policies:', e);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { fetchPolicies(); }, [fetchPolicies]);

  const handleDelete = async (id: string) => {
    try {
      await authedFetch(`/api/governance/policies/${id}`, { method: 'DELETE' });
      setPolicies(prev => prev.filter(p => p.id !== id));
      toast({ title: 'Policy deleted', variant: 'default' });
    } catch (e) {
      console.error('Failed to delete policy:', e);
      toast({ title: 'Failed to delete policy', variant: 'destructive' });
    }
  };

  const handleToggleStatus = async (policy: Policy) => {
    const newStatus = policy.status === 'active' ? 'disabled' : 'active';
    try {
      await authedFetch(`/api/governance/policies/${policy.id}`, {
        method: 'PUT',
        body: JSON.stringify({ status: newStatus }),
      });
      setPolicies(prev => prev.map(p => p.id === policy.id ? { ...p, status: newStatus } : p));
      toast({ title: `Policy ${newStatus === 'active' ? 'enabled' : 'disabled'}`, variant: newStatus === 'active' ? 'success' : 'default' });
    } catch (e) {
      console.error('Failed to update policy:', e);
      toast({ title: 'Failed to update policy', variant: 'destructive' });
    }
  };

  const filtered = policies.filter((p) => {
    const matchesSearch = !searchQuery ||
      p.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
      (p.description || '').toLowerCase().includes(searchQuery.toLowerCase());
    const matchesType = typeFilter === 'All' || p.policy_type === typeFilter;
    const matchesStatus = statusFilter === 'All' || p.status === statusFilter;
    return matchesSearch && matchesType && matchesStatus;
  });

  const activeCount = policies.filter(p => p.status === 'active').length;
  const totalViolations = policies.reduce((s, p) => s + (p.violation_count || 0), 0);
  const draftCount = policies.filter(p => p.status === 'draft').length;

  const stats = [
    { label: 'Active Policies', value: String(activeCount), icon: ShieldCheck, color: 'text-emerald-600 dark:text-emerald-400', bg: 'bg-emerald-500/10' },
    { label: 'Violations Today', value: String(totalViolations), icon: AlertTriangle, color: 'text-red-600 dark:text-red-400', bg: 'bg-red-500/10' },
    { label: 'Enforcement Rate', value: policies.length > 0 ? `${Math.round((activeCount / policies.length) * 100)}%` : '—', icon: Activity, color: 'text-blue-600 dark:text-blue-400', bg: 'bg-blue-500/10' },
    { label: 'Policies Pending Review', value: String(draftCount), icon: Clock, color: 'text-amber-600 dark:text-amber-400', bg: 'bg-amber-500/10' },
  ];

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
          <div className="p-2 rounded-lg bg-violet-500/10">
            <Shield className="h-6 w-6 text-violet-600 dark:text-violet-400" />
          </div>
          <div>
            <h1 className="text-2xl font-bold tracking-tight">Policy Engine</h1>
            <p className="text-sm text-muted-foreground">Define and enforce governance rules across your AI operations</p>
          </div>
        </div>
        <Button className="gap-2" onClick={() => setShowCreateModal(true)}>
          <Plus className="h-4 w-4" />
          Create Policy
        </Button>
      </div>

      {/* Stats */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {stats.map((stat) => (
          <Card key={stat.label}>
            <CardContent className="flex items-center gap-4 p-5">
              <div className={cn('p-2.5 rounded-lg', stat.bg)}>
                <stat.icon className={cn('h-5 w-5', stat.color)} />
              </div>
              <div>
                <p className="text-sm text-muted-foreground">{stat.label}</p>
                <p className="text-2xl font-semibold tracking-tight">{stat.value}</p>
              </div>
            </CardContent>
          </Card>
        ))}
      </div>

      {/* Search & Filters */}
      <div className="flex flex-col sm:flex-row gap-3">
        <div className="relative flex-1">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
          <Input placeholder="Search policies..." value={searchQuery} onChange={(e) => setSearchQuery(e.target.value)} className="pl-9" />
        </div>
        <div className="relative">
          <Button variant="outline" className="gap-2 min-w-[150px] justify-between"
            onClick={() => { setShowTypeDropdown(!showTypeDropdown); setShowStatusDropdown(false); }}>
            <span className="flex items-center gap-2"><Filter className="h-4 w-4" />{typeFilter === 'All' ? 'All Types' : POLICY_TYPE_LABELS[typeFilter] || typeFilter}</span>
            <ChevronDown className="h-3.5 w-3.5 opacity-50" />
          </Button>
          {showTypeDropdown && (
            <div className="absolute right-0 top-full mt-1 z-50 min-w-[180px] rounded-md border bg-popover p-1 shadow-md">
              {allTypes.map((t) => (
                <button key={t} className={cn('w-full text-left px-3 py-1.5 text-sm rounded-sm hover:bg-accent hover:text-accent-foreground', typeFilter === t && 'bg-accent text-accent-foreground font-medium')}
                  onClick={() => { setTypeFilter(t); setShowTypeDropdown(false); }}>
                  {t === 'All' ? 'All Types' : POLICY_TYPE_LABELS[t] || t}
                </button>
              ))}
            </div>
          )}
        </div>
        <div className="relative">
          <Button variant="outline" className="gap-2 min-w-[140px] justify-between"
            onClick={() => { setShowStatusDropdown(!showStatusDropdown); setShowTypeDropdown(false); }}>
            <span className="flex items-center gap-2"><Eye className="h-4 w-4" />{statusFilter === 'All' ? 'All Statuses' : statusFilter}</span>
            <ChevronDown className="h-3.5 w-3.5 opacity-50" />
          </Button>
          {showStatusDropdown && (
            <div className="absolute right-0 top-full mt-1 z-50 min-w-[150px] rounded-md border bg-popover p-1 shadow-md">
              {allStatuses.map((s) => (
                <button key={s} className={cn('w-full text-left px-3 py-1.5 text-sm rounded-sm hover:bg-accent hover:text-accent-foreground', statusFilter === s && 'bg-accent text-accent-foreground font-medium')}
                  onClick={() => { setStatusFilter(s); setShowStatusDropdown(false); }}>
                  {s === 'All' ? 'All Statuses' : s.charAt(0).toUpperCase() + s.slice(1)}
                </button>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Quick Templates (shown when no policies exist) */}
      {policies.length === 0 && (
        <Card className="border-dashed">
          <div className="p-5">
            <h3 className="text-sm font-semibold text-foreground mb-1">Quick Start Templates</h3>
            <p className="text-xs text-muted-foreground mb-4">Create a policy from a template in one click</p>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
              {[
                { name: 'Cost Limit per Run', type: 'cost_limit', severity: 'high', enforcement: 'pause', desc: 'Pause agents that exceed $5 per run' },
                { name: 'Approval for Emails', type: 'approval', severity: 'medium', enforcement: 'pause', desc: 'Require human approval before sending emails' },
                { name: 'PII Detection', type: 'pii_handling', severity: 'critical', enforcement: 'block', desc: 'Block actions containing PII data' },
                { name: 'Rate Limit', type: 'rate_limit', severity: 'medium', enforcement: 'block', desc: 'Limit agents to 100 actions per hour' },
                { name: 'Content Safety', type: 'content_filter', severity: 'high', enforcement: 'block', desc: 'Block harmful or inappropriate AI output' },
                { name: 'Action Timeout', type: 'timeout', severity: 'low', enforcement: 'alert', desc: 'Alert when actions take longer than 30 seconds' },
              ].map(tpl => (
                <button
                  key={tpl.name}
                  onClick={async () => {
                    try {
                      await authedFetch('/api/governance/policies', {
                        method: 'POST',
                        body: JSON.stringify({
                          name: tpl.name,
                          description: tpl.desc,
                          policy_type: tpl.type,
                          severity: tpl.severity,
                          enforcement_action: tpl.enforcement,
                          config: {},
                          status: 'active',
                          scope: 'all',
                        }),
                      });
                      toast({ title: 'Policy created from template', description: tpl.name, variant: 'success' });
                      fetchPolicies();
                    } catch (e) {
                      toast({ title: 'Failed to create policy', variant: 'destructive' });
                    }
                  }}
                  className="flex items-start gap-3 p-3 rounded-lg border border-border/60 hover:border-border hover:bg-accent/30 transition-all text-left"
                >
                  <div className="min-w-0">
                    <p className="text-xs font-medium text-foreground">{tpl.name}</p>
                    <p className="text-[11px] text-muted-foreground mt-0.5">{tpl.desc}</p>
                  </div>
                </button>
              ))}
            </div>
          </div>
        </Card>
      )}

      {/* Policies Table */}
      <Card>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b bg-muted/50">
                <th className="text-left font-medium text-muted-foreground px-4 py-3">Policy Name</th>
                <th className="text-left font-medium text-muted-foreground px-4 py-3">Type</th>
                <th className="text-left font-medium text-muted-foreground px-4 py-3">Severity</th>
                <th className="text-left font-medium text-muted-foreground px-4 py-3">Enforcement</th>
                <th className="text-left font-medium text-muted-foreground px-4 py-3">Status</th>
                <th className="text-right font-medium text-muted-foreground px-4 py-3">Violations</th>
                <th className="text-right font-medium text-muted-foreground px-4 py-3 w-24">Actions</th>
              </tr>
            </thead>
            <tbody>
              {filtered.length === 0 && (
                <tr>
                  <td colSpan={7} className="text-center py-12 text-muted-foreground">
                    <FileText className="h-8 w-8 mx-auto mb-2 opacity-40" />
                    {policies.length === 0
                      ? 'No policies yet. Create your first governance policy.'
                      : 'No policies match your filters.'}
                  </td>
                </tr>
              )}
              {filtered.map((policy) => {
                const enforcement = ENFORCEMENT_CONFIG[policy.enforcement_action] || ENFORCEMENT_CONFIG.block;
                const EnfIcon = enforcement.icon;
                return (
                  <tr key={policy.id} className="border-b last:border-b-0 hover:bg-muted/30 transition-colors">
                    <td className="px-4 py-3.5">
                      <div>
                        <div className="flex items-center gap-2">
                          <Shield className="h-4 w-4 text-muted-foreground shrink-0" />
                          <span className="font-medium">{policy.name}</span>
                        </div>
                        {policy.description && (
                          <p className="text-xs text-muted-foreground mt-0.5 ml-6">{policy.description}</p>
                        )}
                      </div>
                    </td>
                    <td className="px-4 py-3.5">
                      <Badge variant={TYPE_BADGE_VARIANT[policy.policy_type] || 'secondary'}>
                        {POLICY_TYPE_LABELS[policy.policy_type] || policy.policy_type}
                      </Badge>
                    </td>
                    <td className="px-4 py-3.5">
                      <span className={cn('text-sm font-medium capitalize', SEVERITY_STYLES[policy.severity] || '')}>
                        {policy.severity}
                      </span>
                    </td>
                    <td className="px-4 py-3.5">
                      <span className={cn('inline-flex items-center gap-1.5 text-sm font-medium', enforcement.className)}>
                        <EnfIcon className="h-3.5 w-3.5" />
                        {enforcement.label}
                      </span>
                    </td>
                    <td className="px-4 py-3.5">
                      <span className={cn('inline-flex items-center gap-1.5 text-xs font-medium px-2 py-0.5 rounded-full border', STATUS_STYLES[policy.status] || STATUS_STYLES.draft)}>
                        <span className={cn('h-1.5 w-1.5 rounded-full', policy.status === 'active' ? 'bg-emerald-500' : policy.status === 'draft' ? 'bg-gray-400' : 'bg-red-500')} />
                        {policy.status.charAt(0).toUpperCase() + policy.status.slice(1)}
                      </span>
                    </td>
                    <td className="px-4 py-3.5 text-right tabular-nums">
                      {(policy.violation_count || 0) > 0
                        ? <span className="text-red-600 dark:text-red-400 font-medium">{policy.violation_count}</span>
                        : <span className="text-muted-foreground">0</span>}
                    </td>
                    <td className="px-4 py-3.5 text-right">
                      <div className="flex items-center justify-end gap-1">
                        <Button variant="ghost" size="icon" className="h-7 w-7" title={policy.status === 'active' ? 'Disable' : 'Enable'}
                          onClick={() => handleToggleStatus(policy)}>
                          <Power size={14} className={policy.status === 'active' ? 'text-emerald-500' : 'text-muted-foreground'} />
                        </Button>
                        <Button variant="ghost" size="icon" className="h-7 w-7 text-destructive hover:text-destructive"
                          onClick={() => handleDelete(policy.id)}>
                          <Trash2 size={14} />
                        </Button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <div className="flex items-center justify-between px-4 py-3 border-t text-sm text-muted-foreground">
          <span>Showing {filtered.length} of {policies.length} policies</span>
          <span className="text-xs">Last synced: just now</span>
        </div>
      </Card>

      {/* Create Modal */}
      {showCreateModal && (
        <CreatePolicyModal onClose={() => setShowCreateModal(false)} onCreated={fetchPolicies} />
      )}
    </div>
  );
}
