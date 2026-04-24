/**
 * Policies — enforcement rules applied to every check_action.
 *
 * Seven policy types: cost_limit, rate_limit, pii_handling, content_filter,
 * timeout, approval, compliance. Four enforcement actions: allow, log,
 * pause (escalate), block. Policies are versioned; every decision lands
 * in the audit ledger.
 */

import { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus, Search, Trash2, Power, PowerOff } from 'lucide-react';
import { authedFetch } from '../lib/authedFetch';
import { toast } from '../hooks/useToast';
import { usePageTitle } from '../hooks/usePageTitle';
import { PageHeader, Panel, MonoChip, EmptyState, LoadingRow, DecisionPill } from '../components/governance/Primitives';
import { PolicyWizard } from '../components/governance/PolicyWizard';

interface Policy {
  id: string;
  name: string;
  description?: string;
  policy_type: string;
  enforcement_action: 'allow' | 'log' | 'pause' | 'block';
  is_active: boolean;
  config?: Record<string, unknown>;
  created_at?: string;
}

const POLICY_TYPE_DESCRIPTIONS: Record<string, string> = {
  cost_limit: 'Cap how much a single action may cost.',
  rate_limit: 'Throttle actions per minute or per hour.',
  pii_handling: 'Block or log PII in tool inputs.',
  content_filter: 'Block actions containing blocked keywords.',
  timeout: 'Cap actions or cost per tool call.',
  approval: 'Force HITL on matching action patterns.',
  compliance: 'Require risk assessment / compliance score gates.',
};

const ENFORCEMENT_DECISION: Record<string, string> = {
  allow: 'allow',
  log: 'allow',
  pause: 'escalate',
  block: 'deny',
};

export default function PoliciesPage() {
  usePageTitle('Policies');
  const qc = useQueryClient();
  const [search, setSearch] = useState('');
  const [typeFilter, setTypeFilter] = useState('');
  const [wizardOpen, setWizardOpen] = useState(false);

  const { data: policies = [], isLoading } = useQuery({
    queryKey: ['governance', 'policies'],
    queryFn: async () => {
      const r = await authedFetch<{ policies: Policy[] }>('/api/governance/policies');
      return r.policies || [];
    },
  });

  const toggle = useMutation({
    mutationFn: async ({ id, is_active }: { id: string; is_active: boolean }) => {
      await authedFetch(`/api/governance/policies/${id}`, {
        method: 'PATCH',
        body: JSON.stringify({ is_active }),
      });
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ['governance', 'policies'] }),
    onError: (e: Error) => toast({ title: 'Update failed', description: e.message, variant: 'destructive' }),
  });

  const del = useMutation({
    mutationFn: async (id: string) => {
      await authedFetch(`/api/governance/policies/${id}`, { method: 'DELETE' });
    },
    onSuccess: () => {
      toast({ title: 'Policy deleted', variant: 'success' });
      qc.invalidateQueries({ queryKey: ['governance', 'policies'] });
    },
    onError: (e: Error) => toast({ title: 'Delete failed', description: e.message, variant: 'destructive' }),
  });

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return policies.filter((p) => {
      if (q && !p.name.toLowerCase().includes(q)) return false;
      if (typeFilter && p.policy_type !== typeFilter) return false;
      return true;
    });
  }, [policies, search, typeFilter]);

  const types = useMemo(
    () => Array.from(new Set(policies.map((p) => p.policy_type))).sort(),
    [policies],
  );

  return (
    <div className="min-h-screen py-10 px-6 md:px-10">
      <div className="max-w-[1280px] mx-auto">
        <PageHeader
          eyebrow="Govern"
          title="Policies"
          subtitle="Enforcement rules applied to every check_action. Pick a type, define the condition, choose what to do when it fires."
          actions={
            <button
              onClick={() => setWizardOpen(true)}
              className="inline-flex items-center gap-1.5 text-sm font-medium px-4 py-2 rounded-md bg-primary text-primary-foreground hover:opacity-90"
            >
              <Plus size={14} /> New policy
            </button>
          }
        />
        <PolicyWizard open={wizardOpen} onOpenChange={setWizardOpen} />

        <Panel padded={false}>
          <div className="flex items-center gap-3 px-5 py-3 border-b border-border">
            <div className="relative flex-1 max-w-sm">
              <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground/60" />
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search policies"
                className="w-full pl-9 pr-3 py-1.5 text-sm bg-muted/50 border border-border rounded-md focus:outline-none focus:ring-2 focus:ring-ring/20"
              />
            </div>
            <select
              value={typeFilter}
              onChange={(e) => setTypeFilter(e.target.value)}
              className="px-3 py-1.5 text-sm bg-muted/50 border border-border rounded-md focus:outline-none font-mono text-xs"
            >
              <option value="">All types</option>
              {types.map((t) => <option key={t} value={t}>{t}</option>)}
            </select>
            <span className="text-xs text-muted-foreground font-mono ml-auto">
              {filtered.length}{policies.length !== filtered.length && ` / ${policies.length}`} policies
            </span>
          </div>

          {isLoading ? (
            <table className="data-table">
              <thead>
                <tr><th>Policy</th><th>Type</th><th>On match</th><th>Status</th><th></th></tr>
              </thead>
              <tbody><LoadingRow cols={5} /><LoadingRow cols={5} /></tbody>
            </table>
          ) : filtered.length === 0 ? (
            <EmptyState
              title={policies.length === 0 ? 'No policies yet' : 'No policies match'}
              body={
                policies.length === 0
                  ? "Policies layer on top of scopes. A scope says what actions are allowed; a policy says 'but also refuse these, escalate those, and log the rest.'"
                  : undefined
              }
            />
          ) : (
            <table className="data-table">
              <thead>
                <tr>
                  <th>Policy</th>
                  <th>Type</th>
                  <th>On match</th>
                  <th>Status</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {filtered.map((p) => (
                  <tr key={p.id}>
                    <td>
                      <div className="font-medium text-foreground">{p.name}</div>
                      <div className="text-xs text-muted-foreground mt-0.5 max-w-md truncate">
                        {p.description || POLICY_TYPE_DESCRIPTIONS[p.policy_type] || ''}
                      </div>
                    </td>
                    <td><MonoChip>{p.policy_type}</MonoChip></td>
                    <td><DecisionPill decision={ENFORCEMENT_DECISION[p.enforcement_action] || 'neutral'} /></td>
                    <td>
                      <span className={p.is_active ? 'text-[color:var(--decision-allow)] text-xs font-mono' : 'text-muted-foreground text-xs font-mono'}>
                        {p.is_active ? 'active' : 'paused'}
                      </span>
                    </td>
                    <td>
                      <div className="flex items-center justify-end gap-1">
                        <button
                          onClick={() => toggle.mutate({ id: p.id, is_active: !p.is_active })}
                          disabled={toggle.isPending}
                          className="p-1.5 rounded text-muted-foreground hover:text-foreground hover:bg-muted transition-colors disabled:opacity-40"
                          aria-label={p.is_active ? 'Pause policy' : 'Activate policy'}
                        >
                          {p.is_active ? <PowerOff size={13} /> : <Power size={13} />}
                        </button>
                        <button
                          disabled={del.isPending}
                          onClick={() => {
                            if (confirm(`Delete policy "${p.name}"?`)) del.mutate(p.id);
                          }}
                          className="p-1.5 rounded text-muted-foreground hover:text-[color:var(--decision-deny)] hover:bg-muted transition-colors disabled:opacity-40"
                          aria-label="Delete policy"
                        >
                          <Trash2 size={13} />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </Panel>
      </div>
    </div>
  );
}
