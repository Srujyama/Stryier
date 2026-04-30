/**
 * Scopes — what each agent is allowed to do.
 *
 * A scope is a set of (action_type, permission, cost_limit) rules + three
 * cost caps (per-call / daily / monthly). Assigned to one or more MCP
 * clients; governance_engine matches every check_action against the
 * client's scope.
 */

import { useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Search, Trash2, Pencil, Sparkles } from 'lucide-react';
import { authedFetch } from '../lib/authedFetch';
import { toast } from '../hooks/useToast';
import { usePageTitle } from '../hooks/usePageTitle';
import { PageHeader, Panel, MonoChip, EmptyState, LoadingRow, DecisionPill } from '../components/governance/Primitives';

interface ScopeRule {
  action_type: string;
  permission: 'auto_approve' | 'require_approval' | 'deny';
  cost_limit?: number;
}
interface CostCaps {
  per_run?: number;
  daily?: number;
  monthly?: number;
}
interface Scope {
  id: string;
  name: string;
  description: string;
  is_default: boolean;
  agent_id: string | null;
  rules: ScopeRule[];
  cost_caps: CostCaps;
  created_at: string | null;
  updated_at: string | null;
}

interface RegistryEntry {
  id: string;
  name: string;
  // ``linked_system_id`` (the underlying PlatformConnection id) is what
  // mcp:<id> agent_ids resolve against, not ``id`` (the registry row id).
  // Older payloads may omit it; absence means we fall back to the
  // registry id and may still show "mcp:<uuid>" if the binding used the
  // connection id directly. Either way the page renders — it just uses
  // a less-friendly group label.
  linked_system_id?: string;
}

function fmtUSD(n?: number) {
  if (n == null) return '—';
  return '$' + Number(n).toFixed(2);
}

export default function ScopesPage() {
  usePageTitle('Scopes');
  const navigate = useNavigate();
  const qc = useQueryClient();
  const [search, setSearch] = useState('');

  const { data: scopes = [], isLoading } = useQuery({
    queryKey: ['governance', 'scopes'],
    queryFn: async () => {
      const r = await authedFetch<{ scopes: Scope[] }>('/api/governance/scopes');
      return r.scopes || [];
    },
  });

  // Pull the registry so per-agent scope groups can show the MCP client's
  // human name instead of the raw "mcp:<uuid>" agent_id. Stale data is
  // fine here — the labels are advisory; the resolution is server-side.
  const { data: registry = [] } = useQuery({
    queryKey: ['governance', 'registry'],
    queryFn: async () => {
      const r = await authedFetch<{ systems?: RegistryEntry[] }>(
        '/api/governance/registry',
      );
      return r.systems || [];
    },
  });

  const del = useMutation({
    mutationFn: async (id: string) => {
      await authedFetch(`/api/governance/scopes/${id}`, { method: 'DELETE' });
    },
    onSuccess: () => {
      toast({ title: 'Scope deleted', variant: 'success' });
      qc.invalidateQueries({ queryKey: ['governance', 'scopes'] });
    },
    onError: (e: Error) => toast({ title: 'Delete failed', description: e.message, variant: 'destructive' }),
  });

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return scopes.filter((s) => !q || s.name.toLowerCase().includes(q) || s.description.toLowerCase().includes(q));
  }, [scopes, search]);

  // Group filtered scopes by agent_id so accounts running multiple
  // agents see "billing-bot scopes / support-bot scopes / shared
  // scopes" instead of one flat list. The shared bucket holds scopes
  // with agent_id = null — those are the user-wide fallbacks the
  // engine uses when no agent-specific scope matches.
  const groups = useMemo(() => {
    const labelByAgentId = new Map<string, string>();
    for (const r of registry) {
      // MCP synthetic ids are "mcp:<linked_system_id>"; pin both the
      // raw and prefixed forms to the same label so binds via either
      // shape resolve.
      const display = r.name || r.id;
      if (r.linked_system_id) {
        labelByAgentId.set(`mcp:${r.linked_system_id}`, display);
        labelByAgentId.set(r.linked_system_id, display);
      }
      labelByAgentId.set(r.id, display);
      labelByAgentId.set(`mcp:${r.id}`, display);
    }

    const buckets = new Map<string, { label: string; scopes: Scope[] }>();
    const sharedKey = '__shared__';
    for (const s of filtered) {
      if (!s.agent_id) {
        if (!buckets.has(sharedKey)) {
          buckets.set(sharedKey, { label: 'Shared (user-wide fallback)', scopes: [] });
        }
        buckets.get(sharedKey)!.scopes.push(s);
        continue;
      }
      const key = s.agent_id;
      if (!buckets.has(key)) {
        buckets.set(key, {
          label: labelByAgentId.get(key) || key,
          scopes: [],
        });
      }
      buckets.get(key)!.scopes.push(s);
    }

    // Render shared bucket last so per-agent groups read top-down.
    const ordered: { key: string; label: string; scopes: Scope[] }[] = [];
    for (const [key, val] of buckets) {
      if (key === sharedKey) continue;
      ordered.push({ key, ...val });
    }
    ordered.sort((a, b) => a.label.localeCompare(b.label));
    if (buckets.has(sharedKey)) {
      ordered.push({ key: sharedKey, ...buckets.get(sharedKey)! });
    }
    return ordered;
  }, [filtered, registry]);

  return (
    <div className="min-h-screen py-10 px-6 md:px-10">
      <div className="max-w-[1280px] mx-auto">
        <PageHeader
          eyebrow="Govern"
          title="Scopes"
          subtitle="What each agent is allowed to do. Rules + cost caps; evaluated most-specific-first at every check_action."
          actions={
            // Generate-flow is now the canonical authoring path. The
            // manual CRUD page (/scopes/new) still works for power
            // users but is no longer surfaced as a primary CTA — it's
            // accessible from the empty state's "build manually" link
            // below or by typing the URL directly.
            <Link
              to="/scopes/import"
              className="inline-flex items-center gap-1.5 text-sm font-medium px-4 py-2 rounded-md bg-primary text-primary-foreground hover:opacity-90"
              title="Describe your agent or upload a spec; Stryda proposes scope rules."
            >
              <Sparkles size={14} /> Generate scope
            </Link>
          }
        />

        <Panel padded={false}>
          <div className="flex items-center gap-3 px-5 py-3 border-b border-border">
            <div className="relative flex-1 max-w-sm">
              <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground/60" />
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search scopes"
                className="w-full pl-9 pr-3 py-1.5 text-sm bg-muted/50 border border-border rounded-md focus:outline-none focus:ring-2 focus:ring-ring/20"
              />
            </div>
            <span className="text-xs text-muted-foreground font-mono ml-auto">
              {filtered.length}{scopes.length !== filtered.length && ` / ${scopes.length}`} scopes
            </span>
          </div>

          {isLoading ? (
            <table className="data-table">
              <thead>
                <tr><th>Scope</th><th>Rules</th><th>Per-call cap</th><th>Daily cap</th><th>Monthly cap</th><th></th></tr>
              </thead>
              <tbody><LoadingRow cols={6} /><LoadingRow cols={6} /></tbody>
            </table>
          ) : filtered.length === 0 ? (
            <EmptyState
              title={scopes.length === 0 ? 'No scopes yet' : 'No scopes match'}
              body={
                scopes.length === 0
                  ? "Tell Stryda what your agent does — by describing it or uploading a spec — and we'll propose the rules. Two-stage generation extracts the agent's tool catalog first, then writes rules that cover every tool."
                  : undefined
              }
              action={
                scopes.length === 0 ? (
                  <div className="flex items-center gap-2 justify-center">
                    <Link
                      to="/scopes/import"
                      className="inline-flex items-center gap-1.5 text-sm font-medium px-4 py-2 rounded-md bg-primary text-primary-foreground"
                    >
                      <Sparkles size={14} /> Generate scope
                    </Link>
                    <Link
                      to="/scopes/new"
                      className="inline-flex items-center gap-1.5 text-xs text-muted-foreground hover:text-foreground"
                      title="For power users — opens the manual rule builder."
                    >
                      Or build manually
                    </Link>
                  </div>
                ) : undefined
              }
            />
          ) : (
            <div className="divide-y divide-border">
              {groups.map((group) => (
                <div key={group.key}>
                  <div className="flex items-center gap-2 px-5 py-2.5 bg-muted/30 border-b border-border">
                    <span className="text-[11px] uppercase tracking-wider text-muted-foreground font-medium">
                      {group.label}
                    </span>
                    <span className="text-[11px] text-muted-foreground/60 font-mono">
                      {group.scopes.length}
                    </span>
                  </div>
                  <table className="data-table">
                    <thead>
                      <tr>
                        <th>Scope</th>
                        <th>Rules</th>
                        <th className="num">Per-call</th>
                        <th className="num">Daily</th>
                        <th className="num">Monthly</th>
                        <th />
                      </tr>
                    </thead>
                    <tbody>
                      {group.scopes.map((s) => (
                        <tr key={s.id}>
                          <td>
                            <div className="flex items-center gap-2">
                              <span className="font-medium text-foreground">{s.name}</span>
                              {s.is_default && <DecisionPill decision="allow" className="!text-[9px]" />}
                            </div>
                            {s.description && <div className="text-xs text-muted-foreground mt-0.5 max-w-md truncate">{s.description}</div>}
                          </td>
                          <td>
                            <div className="flex items-center gap-1 flex-wrap">
                              {s.rules.slice(0, 3).map((r, i) => (
                                <MonoChip key={i}>
                                  {r.action_type}:{r.permission.replace('_', ' ')}
                                </MonoChip>
                              ))}
                              {s.rules.length > 3 && (
                                <span className="text-xs text-muted-foreground">+{s.rules.length - 3}</span>
                              )}
                            </div>
                          </td>
                          <td className="num text-muted-foreground">{fmtUSD(s.cost_caps.per_run)}</td>
                          <td className="num text-muted-foreground">{fmtUSD(s.cost_caps.daily)}</td>
                          <td className="num text-muted-foreground">{fmtUSD(s.cost_caps.monthly)}</td>
                          <td>
                            <div className="flex items-center justify-end gap-1">
                              <button
                                onClick={() => navigate(`/scopes/${s.id}/edit`)}
                                className="p-1.5 rounded text-muted-foreground hover:text-foreground hover:bg-muted transition-colors"
                                aria-label="Edit scope"
                              >
                                <Pencil size={13} />
                              </button>
                              <button
                                disabled={del.isPending}
                                onClick={() => {
                                  if (confirm(`Delete scope "${s.name}"?`)) del.mutate(s.id);
                                }}
                                className="p-1.5 rounded text-muted-foreground hover:text-[color:var(--decision-deny)] hover:bg-muted transition-colors disabled:opacity-40"
                                aria-label="Delete scope"
                              >
                                <Trash2 size={13} />
                              </button>
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ))}
            </div>
          )}
        </Panel>
      </div>
    </div>
  );
}
