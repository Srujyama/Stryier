/**
 * Agent detail — MCP-native governance view for one registered system.
 *
 * Consumes the AISystemRegistry shape from GET /api/governance/registry/{id}.
 * Pre-pivot tiles (budget reservoirs, reputation tier, compliance score
 * history, daily activity sparkline) are gone — they had no data source on
 * MCP-client rows and rendered as zeros on every fresh account.
 */

import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import {
  ArrowLeft,
  ArrowUpRight,
  Loader2,
  AlertTriangle,
  RotateCw,
  Trash2,
  Copy,
  Check,
  ExternalLink,
} from 'lucide-react';
import { authedFetch } from '../lib/authedFetch';
import { toast } from '../hooks/useToast';
import { usePageTitle } from '../hooks/usePageTitle';
import {
  PageHeader,
  Panel,
  DecisionPill,
  MonoChip,
  EmptyState,
} from '../components/governance/Primitives';

/* ── Types (local — match backend shapes 1:1) ─────────────────────────── */

interface RegistryEntry {
  id: string;
  name: string;
  description?: string;
  system_type: string; // "agent" | "mcp_client" | "chatbot" | ...
  model?: string;
  owner?: string;
  department?: string;
  risk_level?: string;
  status?: string;
  has_guardrails?: boolean;
  has_approval_gates?: boolean;
  has_budget_cap?: boolean;
  is_customer_facing?: boolean;
  data_classification?: string;
  compliance_tags?: string[];
  linked_system_id?: string | null;
  last_active_at?: string | null;
  registered_at?: string | null;
  updated_at?: string | null;
}

interface LedgerRow {
  id: string;
  agent_id?: string;
  action_type: string;
  authorization_result: string;
  authorization_reason?: string;
  cost_usd?: number;
  duration_ms?: number;
  integrity_hash?: string;
  created_at?: string;
}

interface EscalationRow {
  id: string;
  action_type?: string;
  reason?: string;
  status?: string;
  created_at?: string;
  decided_at?: string | null;
}

interface McpClient {
  id: string;
  name: string;
  kind: string;
  status?: string;
  created_at?: string | null;
  last_sync_at?: string | null;
}

interface ScopeRow {
  id: string;
  name: string;
  description?: string;
  is_default?: boolean;
}

/* ── Helpers ─────────────────────────────────────────────────────────── */

const KIND_LABEL: Record<string, string> = {
  claude_desktop: 'Claude Desktop',
  cursor: 'Cursor',
  custom: 'Custom',
  other: 'Other',
};

function fmtDate(iso?: string | null) {
  if (!iso) return '—';
  return new Date(iso).toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
}

function fmtDatetime(iso?: string | null) {
  if (!iso) return '—';
  return new Date(iso).toLocaleString('en-US', {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function fmtAgo(iso?: string | null) {
  if (!iso) return '—';
  const s = Math.max(0, (Date.now() - new Date(iso).getTime()) / 1000);
  if (s < 60) return `${Math.floor(s)}s ago`;
  if (s < 3600) return `${Math.floor(s / 60)}m ago`;
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`;
  return `${Math.floor(s / 86400)}d ago`;
}

function fmtCost(n?: number) {
  if (n == null || n === 0) return '—';
  if (n < 0.01) return `$${n.toFixed(4)}`;
  return `$${n.toFixed(2)}`;
}

function CopyChip({ text, label }: { text: string; label?: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <button
      onClick={() => {
        navigator.clipboard.writeText(text).catch(() => {});
        setCopied(true);
        setTimeout(() => setCopied(false), 1500);
      }}
      className="inline-flex items-center gap-1 text-[11px] font-mono text-muted-foreground hover:text-foreground transition-colors"
      title="Copy"
    >
      {copied ? <Check size={11} /> : <Copy size={11} />}
      <span className="truncate max-w-[180px]">{label ?? text}</span>
    </button>
  );
}

/* ── Page ────────────────────────────────────────────────────────────── */

export default function AgentDetailPage() {
  usePageTitle('Agent');
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();

  const [entry, setEntry] = useState<RegistryEntry | null>(null);
  const [client, setClient] = useState<McpClient | null>(null);
  const [ledger, setLedger] = useState<LedgerRow[]>([]);
  const [escalations, setEscalations] = useState<EscalationRow[]>([]);
  const [defaultScope, setDefaultScope] = useState<ScopeRow | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [actionBusy, setActionBusy] = useState<'rotate' | 'revoke' | null>(null);

  // Run Explorer filters — client-side against the most recent 100 rows.
  // The backend exposes equivalent filters via query params (result=,
  // date_from=) if a deeper history is ever needed; for one agent's
  // recent activity view, 100 rows is enough that a client-side filter
  // is responsive without re-fetching on every chip click.
  const [filterDecision, setFilterDecision] = useState<
    'all' | 'authorized' | 'escalated' | 'denied'
  >('all');
  const [filterRange, setFilterRange] = useState<'1h' | '24h' | '7d' | 'all'>(
    'all',
  );

  useEffect(() => {
    if (!id) return;
    let cancelled = false;

    setLoading(true);
    setError(null);

    (async () => {
      try {
        const reg = await authedFetch<RegistryEntry>(
          `/api/governance/registry/${id}`,
        );
        if (cancelled) return;
        setEntry(reg);

        // Ledger uses agent_id = `mcp:<linked_system_id>` for MCP tool calls,
        // and the registry entry id for legacy agent rows. We probe both so
        // the page works for either shape.
        const linkedId = reg.linked_system_id ?? '';
        const ledgerCandidates: string[] = [];
        if (reg.system_type === 'mcp_client' && linkedId) {
          ledgerCandidates.push(`mcp:${linkedId}`);
        }
        ledgerCandidates.push(reg.id);

        const ledgerResults: LedgerRow[] = [];
        for (const key of ledgerCandidates) {
          try {
            const r = await authedFetch<
              LedgerRow[] | { entries?: LedgerRow[]; items?: LedgerRow[] }
            >(`/api/governance/ledger?agent_id=${encodeURIComponent(key)}&limit=100`);
            // Backend returns `{entries}`, legacy callers returned `{items}`;
            // array responses are from older admin endpoints. Accept all three.
            const rows = Array.isArray(r) ? r : (r?.entries ?? r?.items ?? []);
            if (rows.length) {
              ledgerResults.push(...rows);
              break;
            }
          } catch {
            /* ignore, try next key */
          }
        }
        if (cancelled) return;
        setLedger(ledgerResults);

        const escalationResults: EscalationRow[] = [];
        for (const key of ledgerCandidates) {
          try {
            const r = await authedFetch<
              EscalationRow[] | { escalations?: EscalationRow[]; items?: EscalationRow[] }
            >(
              `/api/governance/escalations?agent_id=${encodeURIComponent(key)}&limit=10`,
            );
            const rows = Array.isArray(r) ? r : (r?.escalations ?? r?.items ?? []);
            if (rows.length) {
              escalationResults.push(...rows);
              break;
            }
          } catch {
            /* ignore */
          }
        }
        if (cancelled) return;
        setEscalations(escalationResults);

        // For MCP clients, fetch the matching PlatformConnection so we can
        // show kind / status / last-sync and offer rotate/revoke.
        if (reg.system_type === 'mcp_client' && linkedId) {
          try {
            const r = await authedFetch<{ clients?: McpClient[] }>(
              '/api/mcp/clients',
            );
            const match = (r.clients ?? []).find((c) => c.id === linkedId);
            if (!cancelled) setClient(match ?? null);
          } catch {
            /* best effort */
          }
        }

        // Default scope (for the scope-binding tile fallback).
        try {
          const r = await authedFetch<{ scopes?: ScopeRow[] } | ScopeRow[]>(
            '/api/governance/scopes',
          );
          const scopes = Array.isArray(r) ? r : r.scopes ?? [];
          const def = scopes.find((s) => s.is_default) ?? null;
          if (!cancelled) setDefaultScope(def);
        } catch {
          /* best effort */
        }
      } catch (e) {
        if (!cancelled) {
          setError(e instanceof Error ? e.message : 'Failed to load agent');
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [id]);

  const kindLabel = useMemo(() => {
    if (!client) return null;
    return KIND_LABEL[client.kind] ?? client.kind;
  }, [client]);

  const handleRotate = async () => {
    if (!client) return;
    if (
      !window.confirm(
        `Rotate the bearer token for "${client.name}"? The previous token keeps working for 5 minutes.`,
      )
    ) {
      return;
    }
    setActionBusy('rotate');
    try {
      const r = await authedFetch<{ token?: string }>(
        `/api/mcp/clients/${client.id}/rotate`,
        { method: 'POST' },
      );
      if (r.token) {
        navigator.clipboard.writeText(r.token).catch(() => {});
        toast({
          title: 'New bearer copied to clipboard',
          description: 'Previous token expires in 5 minutes.',
          variant: 'success',
        });
      } else {
        toast({ title: 'Token rotated', variant: 'success' });
      }
    } catch (e) {
      toast({
        title: 'Rotate failed',
        description: e instanceof Error ? e.message : 'Unknown error',
        variant: 'destructive',
      });
    } finally {
      setActionBusy(null);
    }
  };

  const handleRevoke = async () => {
    if (!client) return;
    if (
      !window.confirm(
        `Revoke "${client.name}"? All tokens stop working immediately and the client will disappear from this registry.`,
      )
    ) {
      return;
    }
    setActionBusy('revoke');
    try {
      await authedFetch(`/api/mcp/clients/${client.id}`, { method: 'DELETE' });
      toast({ title: 'Client revoked', variant: 'success' });
      navigate('/ai-registry');
    } catch (e) {
      toast({
        title: 'Revoke failed',
        description: e instanceof Error ? e.message : 'Unknown error',
        variant: 'destructive',
      });
      setActionBusy(null);
    }
  };

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center">
        <Loader2 size={28} className="animate-spin text-muted-foreground" />
      </div>
    );
  }

  if (error || !entry) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center gap-4">
        <AlertTriangle size={36} className="text-muted-foreground" />
        <p className="text-sm text-muted-foreground">{error || 'Agent not found.'}</p>
        <Link
          to="/ai-registry"
          className="inline-flex items-center gap-1.5 text-sm font-medium px-4 py-2 rounded-md border border-border hover:bg-muted transition-colors"
        >
          <ArrowLeft size={14} /> Back to Agents
        </Link>
      </div>
    );
  }

  const isMcpClient = entry.system_type === 'mcp_client';
  const statusLabel = (entry.status || 'active').toLowerCase();

  return (
    <div className="min-h-screen py-10 px-6 md:px-10">
      <div className="max-w-[1280px] mx-auto">
        <Link
          to="/ai-registry"
          className="inline-flex items-center gap-1.5 text-xs text-muted-foreground hover:text-foreground mb-6 transition-colors"
        >
          <ArrowLeft size={12} /> All agents
        </Link>

        <PageHeader
          eyebrow={isMcpClient ? 'MCP client' : entry.system_type}
          title={entry.name}
          subtitle={
            entry.description ||
            (isMcpClient
              ? 'An MCP client connected to Stryda. Every tool call it makes goes through the pipeline.'
              : 'A registered AI system under governance.')
          }
          actions={
            <DecisionPill
              decision={
                statusLabel === 'active'
                  ? 'allow'
                  : statusLabel === 'suspended'
                    ? 'deny'
                    : 'neutral'
              }
            />
          }
        />

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          {/* ── Client info ─────────────────────────────────────────── */}
          <Panel title="Client">
            <dl className="space-y-3 text-sm">
              <Row label="Name" value={entry.name} />
              {kindLabel && <Row label="Kind" value={kindLabel} />}
              {client?.status && (
                <Row
                  label="Connection"
                  value={<MonoChip>{client.status}</MonoChip>}
                />
              )}
              <Row label="Registered" value={fmtDate(entry.registered_at)} />
              <Row
                label="Last active"
                value={
                  entry.last_active_at ? fmtAgo(entry.last_active_at) : '—'
                }
              />
              {client?.id && (
                <Row
                  label="Client ID"
                  value={<CopyChip text={client.id} label={client.id.slice(0, 12) + '…'} />}
                />
              )}
            </dl>
          </Panel>

          {/* ── Scope binding ───────────────────────────────────────── */}
          <Panel
            title="Scope"
            actions={
              <Link
                to={`/scopes/new?agent=${entry.id}`}
                className="text-xs text-muted-foreground hover:text-foreground inline-flex items-center gap-1"
              >
                define new <ArrowUpRight size={12} />
              </Link>
            }
          >
            {defaultScope ? (
              <div className="text-sm">
                <div className="flex items-center gap-2 mb-1">
                  <span className="font-medium text-foreground">{defaultScope.name}</span>
                  <MonoChip>default</MonoChip>
                </div>
                {defaultScope.description && (
                  <p className="text-xs text-muted-foreground leading-relaxed">
                    {defaultScope.description}
                  </p>
                )}
                <Link
                  to={`/scopes/${defaultScope.id}/edit`}
                  className="inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground mt-3"
                >
                  edit scope <ArrowUpRight size={12} />
                </Link>
              </div>
            ) : (
              <p className="text-xs text-muted-foreground">
                No default scope yet. Without one, every call is evaluated
                against the global policy list.{' '}
                <Link
                  to={`/scopes/new?agent=${entry.id}`}
                  className="underline underline-offset-2 text-foreground"
                >
                  Define a scope
                </Link>{' '}
                for this agent.
              </p>
            )}
          </Panel>

          {/* ── Danger zone ─────────────────────────────────────────── */}
          {isMcpClient && client && (
            <Panel title="Danger zone">
              <div className="space-y-3">
                <button
                  onClick={handleRotate}
                  disabled={actionBusy != null}
                  className="w-full inline-flex items-center justify-between gap-2 px-3 py-2 rounded-md border border-border text-sm hover:bg-muted transition-colors disabled:opacity-50"
                >
                  <span className="flex items-center gap-2">
                    <RotateCw size={13} /> Rotate bearer token
                  </span>
                  <span className="text-[11px] text-muted-foreground">
                    {actionBusy === 'rotate' ? '…' : '5m overlap'}
                  </span>
                </button>
                <button
                  onClick={handleRevoke}
                  disabled={actionBusy != null}
                  className="w-full inline-flex items-center justify-between gap-2 px-3 py-2 rounded-md border border-border text-sm hover:bg-destructive/10 hover:border-destructive/40 hover:text-destructive transition-colors disabled:opacity-50"
                >
                  <span className="flex items-center gap-2">
                    <Trash2 size={13} /> Revoke client
                  </span>
                  <span className="text-[11px] text-muted-foreground">
                    {actionBusy === 'revoke' ? '…' : 'immediate'}
                  </span>
                </button>
              </div>
            </Panel>
          )}
        </div>

        {/* ── Run Explorer — timeline with decision/time filters ──── */}
        <RunExplorer
          ledger={ledger}
          filterDecision={filterDecision}
          setFilterDecision={setFilterDecision}
          filterRange={filterRange}
          setFilterRange={setFilterRange}
        />

        {/* ── Recent escalations ───────────────────────────────────── */}
        <Panel
          className="mt-6"
          title="Recent escalations"
          actions={
            <Link
              to="/approvals"
              className="text-xs text-muted-foreground hover:text-foreground inline-flex items-center gap-1"
            >
              queue <ExternalLink size={12} />
            </Link>
          }
          padded={false}
        >
          {escalations.length === 0 ? (
            <EmptyState
              title="No escalations yet"
              body="Calls that require human approval will land in the escalation queue."
            />
          ) : (
            <table className="data-table">
              <thead>
                <tr>
                  <th>Tool</th>
                  <th>Reason</th>
                  <th>Status</th>
                  <th>Opened</th>
                  <th>Decided</th>
                </tr>
              </thead>
              <tbody>
                {escalations.map((e) => (
                  <tr key={e.id}>
                    <td>
                      <MonoChip>{e.action_type || '—'}</MonoChip>
                    </td>
                    <td className="text-muted-foreground text-xs max-w-[360px] truncate">
                      {e.reason || '—'}
                    </td>
                    <td>
                      <DecisionPill decision={(e.status || 'pending').toLowerCase()} />
                    </td>
                    <td className="text-muted-foreground text-xs font-mono tabular-nums">
                      {fmtDatetime(e.created_at)}
                    </td>
                    <td className="text-muted-foreground text-xs font-mono tabular-nums">
                      {e.decided_at ? fmtDatetime(e.decided_at) : '—'}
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

/* ── Row helper (tiny, inline) ─────────────────────────────────────── */

function Row({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="flex items-baseline justify-between gap-3">
      <dt className="text-[11px] uppercase tracking-[0.1em] text-muted-foreground font-mono shrink-0">
        {label}
      </dt>
      <dd className="text-sm text-foreground text-right min-w-0">{value}</dd>
    </div>
  );
}

/* ── Run Explorer ─────────────────────────────────────────────────────
 *
 * Timeline view of the ledger rows for this agent, grouped by day, with
 * chip filters for decision + time range. The component is pure on the
 * props it receives — it does not re-fetch. The parent fetches 100 rows;
 * we narrow client-side. This matches the loop spec's definition of a
 * "timeline with filter-by-decision," which is what was missing from
 * the previous flat table.
 *
 * The Verify-this-JWT modal on the homepage answers the attestation
 * side of trust; this Panel answers the per-agent observability side.
 */

type DecisionFilter = 'all' | 'authorized' | 'escalated' | 'denied';
type RangeFilter = '1h' | '24h' | '7d' | 'all';

const RANGE_MS: Record<Exclude<RangeFilter, 'all'>, number> = {
  '1h': 60 * 60 * 1000,
  '24h': 24 * 60 * 60 * 1000,
  '7d': 7 * 24 * 60 * 60 * 1000,
};

function groupByDay(rows: LedgerRow[]): Array<{ dayKey: string; rows: LedgerRow[] }> {
  const groups = new Map<string, LedgerRow[]>();
  for (const r of rows) {
    if (!r.created_at) continue;
    const d = new Date(r.created_at);
    const key = d.toISOString().slice(0, 10); // YYYY-MM-DD
    const bucket = groups.get(key);
    if (bucket) bucket.push(r);
    else groups.set(key, [r]);
  }
  return Array.from(groups.entries())
    .sort((a, b) => (a[0] < b[0] ? 1 : -1))
    .map(([dayKey, rows]) => ({ dayKey, rows }));
}

function dayHeader(dayKey: string): string {
  const d = new Date(dayKey + 'T00:00:00');
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const diffDays = Math.round((today.getTime() - d.getTime()) / (24 * 60 * 60 * 1000));
  if (diffDays === 0) return 'Today';
  if (diffDays === 1) return 'Yesterday';
  if (diffDays < 7) return d.toLocaleDateString('en-US', { weekday: 'long' });
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
}

function RunExplorer(props: {
  ledger: LedgerRow[];
  filterDecision: DecisionFilter;
  setFilterDecision: (v: DecisionFilter) => void;
  filterRange: RangeFilter;
  setFilterRange: (v: RangeFilter) => void;
}) {
  const { ledger, filterDecision, setFilterDecision, filterRange, setFilterRange } = props;

  const filtered = useMemo(() => {
    const now = Date.now();
    return ledger.filter((row) => {
      if (filterDecision !== 'all' && row.authorization_result !== filterDecision) {
        return false;
      }
      if (filterRange !== 'all' && row.created_at) {
        const ts = new Date(row.created_at).getTime();
        if (Number.isFinite(ts) && now - ts > RANGE_MS[filterRange]) return false;
      }
      return true;
    });
  }, [ledger, filterDecision, filterRange]);

  const groups = useMemo(() => groupByDay(filtered), [filtered]);

  const counts = useMemo(() => {
    const c = { authorized: 0, escalated: 0, denied: 0 };
    for (const r of ledger) {
      if (r.authorization_result === 'authorized') c.authorized++;
      else if (r.authorization_result === 'escalated') c.escalated++;
      else if (r.authorization_result === 'denied') c.denied++;
    }
    return c;
  }, [ledger]);

  return (
    <Panel
      className="mt-6"
      title="Run Explorer"
      subtitle={`Hash-chained decisions, grouped by day. Showing ${filtered.length} of ${ledger.length} recent rows.`}
      actions={
        <Link
          to="/audit"
          className="text-xs text-muted-foreground hover:text-foreground inline-flex items-center gap-1"
        >
          full ledger <ExternalLink size={12} />
        </Link>
      }
    >
      {/* Filter chips */}
      <div className="flex flex-wrap items-center gap-2 mb-4">
        <div className="flex items-center gap-1">
          <span className="text-[10px] uppercase tracking-[0.14em] font-mono text-muted-foreground mr-2">
            Decision
          </span>
          {(
            [
              { v: 'all', label: `All (${ledger.length})`, tone: 'neutral' },
              { v: 'authorized', label: `Allowed (${counts.authorized})`, tone: 'ok' },
              { v: 'escalated', label: `Escalated (${counts.escalated})`, tone: 'amber' },
              { v: 'denied', label: `Denied (${counts.denied})`, tone: 'rose' },
            ] as const
          ).map((c) => (
            <button
              key={c.v}
              type="button"
              onClick={() => setFilterDecision(c.v)}
              className={`rx-chip rx-chip-${c.tone}${
                filterDecision === c.v ? ' rx-chip-active' : ''
              }`}
            >
              {c.label}
            </button>
          ))}
        </div>
        <div className="flex items-center gap-1 ml-auto">
          <span className="text-[10px] uppercase tracking-[0.14em] font-mono text-muted-foreground mr-2">
            Range
          </span>
          {(['1h', '24h', '7d', 'all'] as const).map((r) => (
            <button
              key={r}
              type="button"
              onClick={() => setFilterRange(r)}
              className={`rx-chip rx-chip-neutral${filterRange === r ? ' rx-chip-active' : ''}`}
            >
              {r === 'all' ? 'All' : r}
            </button>
          ))}
        </div>
      </div>

      {ledger.length === 0 ? (
        <EmptyState
          title="No decisions yet"
          body="This agent hasn't called stryda.check_action. Decisions appear here within seconds of the first call."
        />
      ) : filtered.length === 0 ? (
        <EmptyState
          title="No rows match these filters"
          body="Try widening the time range or selecting another decision type."
        />
      ) : (
        <div className="rx-timeline">
          {groups.map((g) => (
            <section key={g.dayKey} className="rx-day">
              <header className="rx-day-head">
                <span className="rx-day-head-t">{dayHeader(g.dayKey)}</span>
                <span className="rx-day-head-n">
                  {g.rows.length} {g.rows.length === 1 ? 'row' : 'rows'}
                </span>
              </header>
              <ul className="rx-entries">
                {g.rows.map((row) => (
                  <li key={row.id} className={`rx-entry rx-entry-${row.authorization_result}`}>
                    <div className="rx-dot" />
                    <div className="rx-entry-body">
                      <div className="rx-entry-row1">
                        <DecisionPill decision={row.authorization_result} />
                        <MonoChip>{row.action_type || '—'}</MonoChip>
                        <span className="rx-entry-cost">{fmtCost(row.cost_usd)}</span>
                        <span className="rx-entry-time">{fmtAgo(row.created_at)}</span>
                      </div>
                      {row.authorization_reason ? (
                        <div className="rx-entry-reason">{row.authorization_reason}</div>
                      ) : null}
                      {row.integrity_hash ? (
                        <div className="rx-entry-hash">
                          <CopyChip
                            text={row.integrity_hash}
                            label={`hash ${row.integrity_hash.slice(0, 10)}…`}
                          />
                        </div>
                      ) : null}
                    </div>
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>
      )}

      <style>{`
        .rx-chip {
          font-family: var(--font-mono, ui-monospace, monospace);
          font-size: 11px; line-height: 1;
          padding: 6px 10px; border-radius: 999px;
          border: 1px solid var(--border, rgba(128,128,128,0.2));
          background: transparent;
          color: var(--muted-foreground, #888);
          cursor: pointer;
          transition: background 150ms ease, border-color 150ms ease, color 150ms ease;
        }
        .rx-chip:hover { border-color: var(--border-strong, rgba(128,128,128,0.35)); color: var(--foreground, #333); }
        .rx-chip-active { color: var(--foreground, #333); background: var(--muted, rgba(128,128,128,0.08)); border-color: var(--border-strong, rgba(128,128,128,0.35)); }
        .rx-chip-ok.rx-chip-active { background: rgba(34,197,94,0.10); border-color: rgba(34,197,94,0.55); color: rgb(22,163,74); }
        .rx-chip-amber.rx-chip-active { background: rgba(245,158,11,0.10); border-color: rgba(245,158,11,0.55); color: rgb(217,119,6); }
        .rx-chip-rose.rx-chip-active { background: rgba(244,63,94,0.10); border-color: rgba(244,63,94,0.55); color: rgb(225,29,72); }

        .rx-timeline { display: flex; flex-direction: column; gap: 18px; }
        .rx-day-head {
          display: flex; align-items: baseline; justify-content: space-between;
          padding-bottom: 6px; margin-bottom: 8px;
          border-bottom: 1px dashed var(--border, rgba(128,128,128,0.2));
        }
        .rx-day-head-t {
          font-family: var(--font-sans, system-ui);
          font-size: 12px; font-weight: 600;
          color: var(--foreground, #333);
          text-transform: uppercase; letter-spacing: 0.08em;
        }
        .rx-day-head-n {
          font-family: var(--font-mono, ui-monospace, monospace);
          font-size: 10.5px; color: var(--muted-foreground, #888);
        }

        .rx-entries { list-style: none; padding: 0; margin: 0; display: flex; flex-direction: column; gap: 6px; }
        .rx-entry {
          display: grid; grid-template-columns: 16px 1fr; gap: 10px;
          padding: 8px 10px;
          border-radius: 6px;
          background: var(--card, rgba(128,128,128,0.03));
          border-left: 2px solid transparent;
          transition: background 150ms ease;
        }
        .rx-entry:hover { background: var(--muted, rgba(128,128,128,0.08)); }
        .rx-entry-authorized { border-left-color: rgba(34,197,94,0.55); }
        .rx-entry-escalated { border-left-color: rgba(245,158,11,0.55); }
        .rx-entry-denied { border-left-color: rgba(244,63,94,0.55); }

        .rx-dot {
          width: 8px; height: 8px; border-radius: 50%;
          margin-top: 7px; margin-left: 4px;
          background: var(--muted-foreground, #888);
        }
        .rx-entry-authorized .rx-dot { background: rgb(34,197,94); }
        .rx-entry-escalated .rx-dot { background: rgb(245,158,11); }
        .rx-entry-denied .rx-dot { background: rgb(244,63,94); }

        .rx-entry-body { display: flex; flex-direction: column; gap: 4px; min-width: 0; }
        .rx-entry-row1 {
          display: flex; align-items: center; gap: 8px; flex-wrap: wrap;
        }
        .rx-entry-cost {
          font-family: var(--font-mono, ui-monospace, monospace);
          font-size: 11px; color: var(--muted-foreground, #888);
          font-variant-numeric: tabular-nums;
        }
        .rx-entry-time {
          margin-left: auto;
          font-family: var(--font-mono, ui-monospace, monospace);
          font-size: 10.5px; color: var(--muted-foreground, #888);
          font-variant-numeric: tabular-nums;
        }
        .rx-entry-reason {
          font-size: 12px; line-height: 1.5;
          color: var(--foreground, #444);
        }
        .rx-entry-hash { display: inline-flex; }
      `}</style>
    </Panel>
  );
}

