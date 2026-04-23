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
              LedgerRow[] | { items?: LedgerRow[] }
            >(`/api/governance/ledger?agent_id=${encodeURIComponent(key)}&limit=25`);
            const rows = Array.isArray(r) ? r : r?.items ?? [];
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
              EscalationRow[] | { items?: EscalationRow[] }
            >(
              `/api/governance/escalations?agent_id=${encodeURIComponent(key)}&limit=10`,
            );
            const rows = Array.isArray(r) ? r : r?.items ?? [];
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

        {/* ── Recent decisions ─────────────────────────────────────── */}
        <Panel
          className="mt-6"
          title="Recent decisions"
          subtitle="The last 25 ledger rows for this agent. Hash-chained and attested."
          actions={
            <Link
              to="/audit"
              className="text-xs text-muted-foreground hover:text-foreground inline-flex items-center gap-1"
            >
              full ledger <ExternalLink size={12} />
            </Link>
          }
          padded={false}
        >
          {ledger.length === 0 ? (
            <EmptyState
              title="No decisions yet"
              body="This agent hasn't called stryda.check_action. Decisions appear here within seconds of the first call."
            />
          ) : (
            <table className="data-table">
              <thead>
                <tr>
                  <th>Decision</th>
                  <th>Tool</th>
                  <th>Reason</th>
                  <th>Cost</th>
                  <th>Row hash</th>
                  <th>When</th>
                </tr>
              </thead>
              <tbody>
                {ledger.map((row) => (
                  <tr key={row.id}>
                    <td>
                      <DecisionPill decision={row.authorization_result} />
                    </td>
                    <td>
                      <MonoChip>{row.action_type || '—'}</MonoChip>
                    </td>
                    <td className="text-muted-foreground text-xs max-w-[300px] truncate">
                      {row.authorization_reason || '—'}
                    </td>
                    <td className="text-muted-foreground text-xs font-mono tabular-nums">
                      {fmtCost(row.cost_usd)}
                    </td>
                    <td>
                      {row.integrity_hash ? (
                        <CopyChip
                          text={row.integrity_hash}
                          label={row.integrity_hash.slice(0, 10) + '…'}
                        />
                      ) : (
                        <span className="text-xs text-muted-foreground">—</span>
                      )}
                    </td>
                    <td className="text-muted-foreground text-xs font-mono tabular-nums">
                      {fmtAgo(row.created_at)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </Panel>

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

