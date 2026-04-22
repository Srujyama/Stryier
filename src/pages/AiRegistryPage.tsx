/**
 * Agents — AI Registry.
 *
 * Every governed agent in one table. Risk, scope, policy, last-decided,
 * customer-facing flag. Click through to /agents/:id/governance.
 */

import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { Plus, Search, ArrowUpRight } from 'lucide-react';
import { governance, qk, type AiRegistryEntry } from '../api/governance';
import { PageHeader, Panel, DecisionPill, MonoChip, EmptyState, LoadingRow } from '../components/governance/Primitives';
import { usePageTitle } from '../hooks/usePageTitle';

function fmtDate(iso?: string) {
  if (!iso) return '—';
  return new Date(iso).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
}

export default function AiRegistryPage() {
  usePageTitle('Agents');
  const [query, setQuery] = useState('');
  const [riskFilter, setRiskFilter] = useState<string>('');

  const { data: agents = [], isLoading } = useQuery({
    queryKey: qk.registry,
    queryFn: governance.listRegistryEntries,
  });

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return agents.filter((a) => {
      if (q && !a.name?.toLowerCase().includes(q)) return false;
      if (riskFilter && a.risk_level !== riskFilter) return false;
      return true;
    });
  }, [agents, query, riskFilter]);

  return (
    <div className="min-h-screen py-10 px-6 md:px-10">
      <div className="max-w-[1280px] mx-auto">
        <PageHeader
          eyebrow="Registry"
          title="Agents"
          subtitle="Every AI system you govern. Each row is an MCP client — one bearer token per agent."
          actions={
            <Link
              to="/register-agent"
              className="inline-flex items-center gap-1.5 text-sm font-medium px-4 py-2 rounded-md bg-primary text-primary-foreground hover:opacity-90"
            >
              <Plus size={14} /> Register agent
            </Link>
          }
        />

        <Panel padded={false}>
          <div className="flex items-center gap-3 px-5 py-3 border-b border-border">
            <div className="relative flex-1 max-w-sm">
              <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground/60" />
              <input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search agents by name"
                className="w-full pl-9 pr-3 py-1.5 text-sm bg-muted/50 border border-border rounded-md focus:outline-none focus:ring-2 focus:ring-ring/20"
              />
            </div>
            <select
              value={riskFilter}
              onChange={(e) => setRiskFilter(e.target.value)}
              className="px-3 py-1.5 text-sm bg-muted/50 border border-border rounded-md focus:outline-none font-mono text-xs"
            >
              <option value="">All risk</option>
              <option value="low">Low</option>
              <option value="medium">Medium</option>
              <option value="high">High</option>
              <option value="critical">Critical</option>
            </select>
            <span className="text-xs text-muted-foreground font-mono ml-auto">
              {filtered.length}{agents.length !== filtered.length && ` / ${agents.length}`} agents
            </span>
          </div>

          {isLoading ? (
            <table className="data-table">
              <thead>
                <tr>
                  <th>Agent</th><th>Type</th><th>Risk</th><th>Guardrails</th><th>Approval</th><th>Registered</th>
                </tr>
              </thead>
              <tbody>
                <LoadingRow cols={6} />
                <LoadingRow cols={6} />
                <LoadingRow cols={6} />
              </tbody>
            </table>
          ) : filtered.length === 0 ? (
            <EmptyState
              title={agents.length === 0 ? 'No agents registered' : 'No agents match that filter'}
              body={
                agents.length === 0
                  ? 'Register an agent to govern its actions. One bearer token per agent; rotate to revoke.'
                  : 'Try a broader risk filter or clear the search.'
              }
              action={
                agents.length === 0 ? (
                  <Link
                    to="/register-agent"
                    className="inline-flex items-center gap-1.5 text-sm font-medium px-4 py-2 rounded-md bg-primary text-primary-foreground"
                  >
                    <Plus size={14} /> Register your first agent
                  </Link>
                ) : undefined
              }
            />
          ) : (
            <table className="data-table">
              <thead>
                <tr>
                  <th>Agent</th>
                  <th>Type</th>
                  <th>Risk</th>
                  <th>Guardrails</th>
                  <th>Approval</th>
                  <th>Registered</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((a) => <AgentRow key={a.id} agent={a} />)}
              </tbody>
            </table>
          )}
        </Panel>
      </div>
    </div>
  );
}

function AgentRow({ agent }: { agent: AiRegistryEntry }) {
  const risk = (agent.risk_level || 'neutral').toLowerCase();
  return (
    <tr>
      <td>
        <Link
          to={`/agents/${agent.id}/governance`}
          className="inline-flex items-center gap-2 font-medium text-foreground hover:underline underline-offset-4"
        >
          {agent.name || 'Untitled'}
          <ArrowUpRight size={12} className="text-muted-foreground" />
        </Link>
      </td>
      <td><MonoChip>{agent.system_type || 'agent'}</MonoChip></td>
      <td>
        <DecisionPill
          decision={
            risk === 'high' || risk === 'critical' ? 'deny' :
            risk === 'medium' ? 'escalate' :
            risk === 'low' ? 'allow' : 'neutral'
          }
        />
      </td>
      <td className="text-muted-foreground text-xs">
        {agent.has_guardrails ? 'enabled' : 'off'}
      </td>
      <td className="text-muted-foreground text-xs">
        {agent.has_approval_gates ? 'gated' : 'autonomous'}
      </td>
      <td className="text-muted-foreground text-xs font-mono">{fmtDate(agent.created_at)}</td>
    </tr>
  );
}
