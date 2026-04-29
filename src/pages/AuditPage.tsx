/**
 * Decisions — the hash-chained audit ledger.
 *
 * Every check_action / record_outcome that passed through mcp/pipeline
 * lives here. Per-user chain: previous_hash links row N to row N-1 so
 * deletion or reordering breaks detectably. "Verify chain" walks the
 * chain and reports the first broken link.
 *
 * Layout: rows are grouped by `agent_id` so a user running multiple
 * agents (Claude Desktop + Cursor + a custom Python agent) can see
 * them as distinct sections instead of one interleaved firehose. Each
 * section header resolves agent_id → MCP-client name (when possible)
 * and shows which Stryda surface (MCP / SDK / API / manual) is
 * managing the agent — that comes from `source_platform` on the row.
 */

import { useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useMutation, useQuery } from '@tanstack/react-query';
import { Search, ShieldCheck, AlertOctagon, Download, Bot } from 'lucide-react';
import { auth } from '../lib/firebase';
import { governance, qk, type LedgerEntry } from '../api/governance';
import { toast } from '../hooks/useToast';
import { usePageTitle } from '../hooks/usePageTitle';
import { fmtLocal } from '../lib/utils';
import { PageHeader, Panel, DecisionPill, MonoChip, EmptyState, LoadingRow } from '../components/governance/Primitives';

const fmtDate = (iso?: string) =>
  fmtLocal(iso, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });

function fmtUSD(n?: number) {
  if (!n && n !== 0) return '';
  if (n === 0) return '';
  if (n < 0.01) return '<$0.01';
  return '$' + n.toFixed(2);
}

function fmtMs(ms?: number) {
  if (!ms || ms <= 0) return '';
  if (ms < 1000) return `${Math.round(ms)}ms`;
  return `${(ms / 1000).toFixed(2)}s`;
}

function short(s: string | undefined, n = 10) {
  if (!s) return '—';
  if (s.length <= n * 2 + 3) return s;
  return s.slice(0, n) + '…' + s.slice(-6);
}

// ── Surface labels ──────────────────────────────────────────────────────────
// `source_platform` is the canonical answer to "which Stryda enforcement
// surface produced this row?" — populated by governance_engine.evaluate_action.
// agent_id falls back to the "mcp:<client_id>" prefix when the surface field
// isn't set (older rows; pre-source_platform).

const SURFACE_LABEL: Record<string, string> = {
  mcp: 'MCP',
  sdk: 'SDK',
  api: 'API',
  manual: 'Manual',
};

const KIND_LABEL: Record<string, string> = {
  claude_desktop: 'Claude Desktop',
  cursor: 'Cursor',
  custom: 'Custom MCP client',
  windsurf: 'Windsurf',
  zed: 'Zed',
};

function inferSurface(e: LedgerEntry): string {
  if (e.source_platform) return e.source_platform;
  const id = e.agent_id || '';
  const colon = id.indexOf(':');
  if (colon > 0) return id.slice(0, colon).toLowerCase();
  return '';
}

function surfaceLabel(s: string) {
  return SURFACE_LABEL[s] || (s ? s.toUpperCase() : '—');
}

// "mcp:924db12e-..." → "924db12e-..."  (only the part after the colon)
function stripPrefix(agentId: string | undefined): string {
  if (!agentId) return '';
  const colon = agentId.indexOf(':');
  return colon > 0 ? agentId.slice(colon + 1) : agentId;
}

interface AgentSummary {
  agentId: string;
  clientName: string | null; // resolved from /api/mcp/clients, null if unresolvable
  clientKind: string | null;
  surface: string;            // mcp | sdk | api | manual | ''
  rows: LedgerEntry[];
  authorized: number;
  escalated: number;
  denied: number;
  totalCost: number;          // 0 if no cost on any row — render as "—" not "$0.00"
  hasCost: boolean;
  lastSeen?: string;
}

export default function AuditPage() {
  usePageTitle('Decisions');
  const [sp, setSp] = useSearchParams();
  const [search, setSearch] = useState('');
  const [limit] = useState(200);
  const [agentFilter, setAgentFilter] = useState<string | null>(null);
  const filterAction = sp.get('action_type') || '';

  const { data, isLoading } = useQuery({
    queryKey: qk.ledger({ limit, action_type: filterAction }),
    queryFn: () =>
      governance.listLedgerEntries({
        limit,
        action_type: filterAction || undefined,
      }),
  });

  // MCP client lookup: PlatformConnection rows behind /api/mcp/clients give
  // us the human name + kind for an "mcp:<client_id>" agent_id. Failure to
  // resolve is fine — section header falls back to the short agent_id.
  const { data: mcpClients } = useQuery({
    queryKey: qk.mcpClients,
    queryFn: governance.listMcpClients,
    staleTime: 60_000,
  });

  // Honest summary strip — pulled from /api/governance/ledger/stats. If the
  // call fails or hasn't fired, we just don't render the strip; we never
  // synthesize numbers.
  const { data: stats } = useQuery({
    queryKey: qk.ledgerStats(30),
    queryFn: () => governance.ledgerStats(30),
    staleTime: 30_000,
  });

  const entries = data?.entries || [];
  const total = data?.total ?? entries.length;

  const verify = useMutation({
    mutationFn: () => governance.verifyLedger(),
    onSuccess: (r) => {
      if (r.ok) {
        toast({ title: 'Chain verified', description: `${r.checked} rows, 0 broken`, variant: 'success' });
      } else {
        toast({
          title: 'Chain broken',
          description: `${r.broken} broken · ${r.checked} checked · ${r.detail || ''}`,
          variant: 'destructive',
        });
      }
    },
    onError: (e: Error) => toast({ title: 'Verify failed', description: e.message, variant: 'destructive' }),
  });

  // agent_id ("mcp:<conn_id>") → { name, kind } from MCP client list.
  const clientById = useMemo(() => {
    const m = new Map<string, { name: string; kind: string }>();
    for (const c of mcpClients || []) m.set(c.id, { name: c.name, kind: c.kind });
    return m;
  }, [mcpClients]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    let out = entries;
    if (q) {
      out = out.filter((e) =>
        [e.agent_id, e.agent_name, e.action_type, e.authorization_result, e.reason, e.authorization_reason, e.integrity_hash, e.model_used, e.source_platform]
          .filter(Boolean)
          .some((v) => v!.toLowerCase().includes(q)),
      );
    }
    if (agentFilter) out = out.filter((e) => (e.agent_id || '—') === agentFilter);
    return out;
  }, [entries, search, agentFilter]);

  // Group by agent_id and roll up summary stats per agent. We always
  // group — even when there's only one agent — so the user sees the
  // "managed by MCP / Claude Desktop" header consistently.
  const agentSummaries = useMemo<AgentSummary[]>(() => {
    const byAgent = new Map<string, LedgerEntry[]>();
    for (const e of filtered) {
      const key = e.agent_id || '—';
      const list = byAgent.get(key);
      if (list) list.push(e);
      else byAgent.set(key, [e]);
    }
    const out: AgentSummary[] = [];
    for (const [agentId, rows] of byAgent.entries()) {
      const surfaces = new Map<string, number>();
      let authorized = 0, escalated = 0, denied = 0;
      let totalCost = 0;
      let hasCost = false;
      let lastSeen: string | undefined;
      let resolvedName: string | null = null;
      let resolvedKind: string | null = null;
      for (const r of rows) {
        const s = inferSurface(r);
        if (s) surfaces.set(s, (surfaces.get(s) || 0) + 1);
        if (r.authorization_result === 'authorized') authorized++;
        else if (r.authorization_result === 'escalated') escalated++;
        else if (r.authorization_result === 'denied') denied++;
        if (r.cost_usd && r.cost_usd > 0) { totalCost += r.cost_usd; hasCost = true; }
        if (!lastSeen || (r.created_at && r.created_at > lastSeen)) lastSeen = r.created_at;
        if (!resolvedName && r.agent_name) resolvedName = r.agent_name;
      }
      // Resolve via MCP client list using the post-prefix part of the id.
      const lookupId = stripPrefix(agentId);
      const clientHit = lookupId ? clientById.get(lookupId) : undefined;
      if (clientHit) {
        resolvedName = resolvedName || clientHit.name;
        resolvedKind = clientHit.kind;
      }
      // Pick the dominant surface for the agent header.
      let surface = '';
      let topCount = 0;
      for (const [s, c] of surfaces) if (c > topCount) { surface = s; topCount = c; }
      out.push({
        agentId,
        clientName: resolvedName,
        clientKind: resolvedKind,
        surface,
        rows,
        authorized,
        escalated,
        denied,
        totalCost,
        hasCost,
        lastSeen,
      });
    }
    return out.sort((a, b) => b.rows.length - a.rows.length);
  }, [filtered, clientById]);

  const distinctAgents = agentSummaries.length;

  return (
    <div className="min-h-screen py-10 px-6 md:px-10">
      <div className="max-w-[1440px] mx-auto">
        <PageHeader
          eyebrow="Observe"
          title="Decisions"
          subtitle="Every governance decision, cryptographically chained. Each row hashes its predecessor; tampering breaks verification."
          actions={
            <div className="flex items-center gap-2">
              <button
                onClick={() => verify.mutate()}
                disabled={verify.isPending}
                className="inline-flex items-center gap-1.5 text-sm font-medium px-4 py-2 rounded-md border border-border hover:bg-muted transition-colors disabled:opacity-50"
              >
                {verify.isPending ? <AlertOctagon size={14} className="animate-pulse" /> : <ShieldCheck size={14} />}
                {verify.isPending ? 'Verifying…' : 'Verify chain'}
              </button>
              <button
                onClick={async () => {
                  try {
                    const token = await auth.currentUser?.getIdToken();
                    const base = import.meta.env.VITE_BACKEND_URL || 'https://stryda.ai';
                    const res = await fetch(`${base}/api/governance/ledger/export?format=csv`, {
                      method: 'POST',
                      headers: token ? { Authorization: `Bearer ${token}` } : {},
                    });
                    if (!res.ok) throw new Error(`Export failed: ${res.status}`);
                    const blob = await res.blob();
                    const url = URL.createObjectURL(blob);
                    const a = document.createElement('a');
                    a.href = url;
                    a.download = 'ledger_export.csv';
                    document.body.appendChild(a);
                    a.click();
                    a.remove();
                    URL.revokeObjectURL(url);
                  } catch (e) {
                    toast({ title: 'Export failed', description: (e as Error).message, variant: 'destructive' });
                  }
                }}
                className="inline-flex items-center gap-1.5 text-sm font-medium px-4 py-2 rounded-md bg-primary text-primary-foreground hover:opacity-90"
              >
                <Download size={14} /> Export
              </button>
            </div>
          }
        />

        {/* Honest summary strip — only render once stats land. Empty user
            shows zeros, not a fabricated baseline. */}
        {stats && stats.total_actions > 0 && (
          <div className="mb-4 grid grid-cols-2 md:grid-cols-5 gap-3">
            <SummaryTile label="Decisions (30d)" value={stats.total_actions.toLocaleString()} />
            <SummaryTile
              label="Allowed"
              value={(stats.by_result.authorized ?? 0).toLocaleString()}
              hint={pct(stats.by_result.authorized, stats.total_actions)}
            />
            <SummaryTile
              label="Escalated"
              value={(stats.by_result.escalated ?? 0).toLocaleString()}
              hint={pct(stats.by_result.escalated, stats.total_actions)}
            />
            <SummaryTile
              label="Denied"
              value={(stats.by_result.denied ?? 0).toLocaleString()}
              hint={pct(stats.by_result.denied, stats.total_actions)}
            />
            <SummaryTile
              label="Avg latency"
              value={stats.avg_duration_ms > 0 ? fmtMs(stats.avg_duration_ms) : '—'}
              hint={stats.total_cost_usd > 0 ? `${fmtUSD(stats.total_cost_usd)} approved` : undefined}
            />
          </div>
        )}

        <Panel padded={false}>
          <div className="flex flex-wrap items-center gap-3 px-5 py-3 border-b border-border">
            <div className="relative flex-1 min-w-[240px] max-w-md">
              <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground/60" />
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search by action, reason, agent, model, surface, or hash…"
                className="w-full pl-9 pr-3 py-1.5 text-sm bg-muted/50 border border-border rounded-md focus:outline-none focus:ring-2 focus:ring-ring/20"
              />
            </div>
            {filterAction && (
              <span className="flex items-center gap-1 text-xs">
                <span className="text-muted-foreground">action:</span>
                <MonoChip>{filterAction}</MonoChip>
                <button
                  onClick={() => { sp.delete('action_type'); setSp(sp); }}
                  className="text-muted-foreground hover:text-foreground"
                >
                  clear
                </button>
              </span>
            )}
            {agentFilter && (
              <span className="flex items-center gap-1 text-xs">
                <span className="text-muted-foreground">agent:</span>
                <MonoChip>{short(agentFilter, 8)}</MonoChip>
                <button
                  onClick={() => setAgentFilter(null)}
                  className="text-muted-foreground hover:text-foreground"
                >
                  clear
                </button>
              </span>
            )}
            <span className="text-xs text-muted-foreground font-mono ml-auto">
              {filtered.length}{filtered.length !== total && ` / ${total}`} rows · {distinctAgents} {distinctAgents === 1 ? 'agent' : 'agents'}
            </span>
          </div>

          {isLoading ? (
            <table className="data-table">
              <thead>
                <tr><th>When</th><th>Decision</th><th>Action</th><th>Surface</th><th>Model</th><th className="num">Latency</th><th className="num">Cost</th><th>Integrity</th></tr>
              </thead>
              <tbody>{[...Array(5)].map((_, i) => <LoadingRow key={i} cols={8} />)}</tbody>
            </table>
          ) : filtered.length === 0 ? (
            <EmptyState
              title="No decisions yet"
              body="Every check_action that hits the pipeline lands here. Register an agent and call stryda.check_action to see rows appear."
              action={
                <Link
                  to="/register-agent"
                  className="inline-flex items-center gap-1.5 text-sm font-medium px-4 py-2 rounded-md bg-primary text-primary-foreground"
                >
                  Register an agent
                </Link>
              }
            />
          ) : (
            agentSummaries.map((a) => (
              <AgentSection
                key={a.agentId}
                summary={a}
                onFilterAgent={() => setAgentFilter(a.agentId === agentFilter ? null : a.agentId)}
                isFiltered={agentFilter === a.agentId}
              />
            ))
          )}
        </Panel>
      </div>
    </div>
  );
}

// ── Agent section ───────────────────────────────────────────────────────────

function AgentSection({
  summary,
  onFilterAgent,
  isFiltered,
}: {
  summary: AgentSummary;
  onFilterAgent: () => void;
  isFiltered: boolean;
}) {
  const { agentId, clientName, clientKind, surface, rows, authorized, escalated, denied, totalCost, hasCost, lastSeen } = summary;
  const isUnknownAgent = agentId === '—';
  const displayName = clientName || (isUnknownAgent ? 'No agent id recorded' : short(stripPrefix(agentId), 8));
  const kindLabel = clientKind ? (KIND_LABEL[clientKind] || clientKind) : null;

  return (
    <div className="border-b border-border last:border-b-0">
      <div className="flex flex-wrap items-center gap-3 px-5 py-3 bg-muted/30 border-b border-border">
        <div className="flex items-center gap-2 min-w-0">
          <Bot size={14} className="text-muted-foreground shrink-0" />
          <span className="text-sm font-medium text-foreground truncate" title={agentId}>
            {displayName}
          </span>
          {kindLabel && (
            <span className="text-xs text-muted-foreground">· {kindLabel}</span>
          )}
        </div>
        <div className="flex items-center gap-2 text-xs">
          <span className="text-muted-foreground">via</span>
          {surface ? (
            <span className="inline-flex items-center px-1.5 py-0.5 rounded bg-foreground/10 text-foreground text-[11px] font-medium uppercase tracking-wide">
              {surfaceLabel(surface)}
            </span>
          ) : (
            <span className="text-muted-foreground">—</span>
          )}
          {!isUnknownAgent && (
            <MonoChip title={agentId}>{short(stripPrefix(agentId), 8)}</MonoChip>
          )}
        </div>
        <div className="flex items-center gap-3 text-xs text-muted-foreground ml-auto">
          <span><span className="text-foreground font-medium">{rows.length}</span> {rows.length === 1 ? 'decision' : 'decisions'}</span>
          {authorized > 0 && <span>· <span className="text-foreground">{authorized}</span> allowed</span>}
          {escalated > 0 && <span>· <span className="text-foreground">{escalated}</span> escalated</span>}
          {denied > 0 && <span>· <span className="text-foreground">{denied}</span> denied</span>}
          {hasCost && <span>· <span className="text-foreground">{fmtUSD(totalCost)}</span></span>}
          {lastSeen && <span>· last {fmtDate(lastSeen)}</span>}
          <button
            onClick={onFilterAgent}
            className="text-muted-foreground hover:text-foreground underline-offset-2 hover:underline"
          >
            {isFiltered ? 'Clear filter' : 'Focus'}
          </button>
        </div>
      </div>
      <table className="data-table">
        <thead>
          <tr>
            <th>When</th>
            <th>Decision</th>
            <th>Action</th>
            <th>Surface</th>
            <th>Model</th>
            <th className="num">Latency</th>
            <th className="num">Cost</th>
            <th>Integrity hash</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((e) => {
            const rowSurface = inferSurface(e);
            return (
              <tr key={e.id}>
                <td className="text-xs font-mono text-muted-foreground whitespace-nowrap">{fmtDate(e.created_at)}</td>
                <td><DecisionPill decision={e.authorization_result} /></td>
                <td><MonoChip>{e.action_type}</MonoChip></td>
                <td>
                  {rowSurface ? (
                    <span className="text-[11px] uppercase tracking-wide text-muted-foreground">{surfaceLabel(rowSurface)}</span>
                  ) : (
                    <span className="text-muted-foreground">—</span>
                  )}
                </td>
                <td className="text-xs text-muted-foreground">{e.model_used || '—'}</td>
                <td className="num text-xs text-muted-foreground">{fmtMs(e.duration_ms) || '—'}</td>
                <td className="num text-xs text-muted-foreground">{fmtUSD(e.cost_usd) || '—'}</td>
                <td>
                  <MonoChip title={e.integrity_hash}>{short(e.integrity_hash)}</MonoChip>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function SummaryTile({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <div className="border border-border rounded-md bg-card px-4 py-3">
      <div className="text-[11px] uppercase tracking-wide text-muted-foreground">{label}</div>
      <div className="mt-1 text-lg font-semibold text-foreground">{value}</div>
      {hint && <div className="text-xs text-muted-foreground mt-0.5">{hint}</div>}
    </div>
  );
}

function pct(n: number | undefined, total: number): string | undefined {
  if (!n || !total) return undefined;
  const p = (n / total) * 100;
  if (p < 0.1) return '<0.1%';
  return `${p.toFixed(p < 10 ? 1 : 0)}%`;
}
