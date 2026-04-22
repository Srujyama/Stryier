/**
 * Decisions — the hash-chained audit ledger.
 *
 * Every check_action / record_outcome that passed through mcp/pipeline
 * lives here. Per-user chain: previous_hash links row N to row N-1 so
 * deletion or reordering breaks detectably. "Verify chain" walks the
 * chain and reports the first broken link.
 */

import { useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useMutation, useQuery } from '@tanstack/react-query';
import { Search, ShieldCheck, AlertOctagon, Download } from 'lucide-react';
import { auth } from '../lib/firebase';
import { governance, qk, type LedgerEntry } from '../api/governance';
import { toast } from '../hooks/useToast';
import { usePageTitle } from '../hooks/usePageTitle';
import { PageHeader, Panel, DecisionPill, MonoChip, EmptyState, LoadingRow } from '../components/governance/Primitives';

function fmtDate(iso?: string) {
  if (!iso) return '—';
  return new Date(iso).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
}

function fmtUSD(n?: number) {
  if (!n) return '';
  if (n < 0.01) return '<$0.01';
  return '$' + n.toFixed(2);
}

function short(s: string | undefined, n = 10) {
  if (!s) return '—';
  if (s.length <= n * 2 + 3) return s;
  return s.slice(0, n) + '…' + s.slice(-6);
}

export default function AuditPage() {
  usePageTitle('Decisions');
  const [sp, setSp] = useSearchParams();
  const [search, setSearch] = useState('');
  const [limit] = useState(200);
  const filterAction = sp.get('action_type') || '';

  const { data, isLoading } = useQuery({
    queryKey: qk.ledger({ limit, action_type: filterAction }),
    queryFn: () =>
      governance.listLedgerEntries({
        limit,
        action_type: filterAction || undefined,
      }),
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

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return entries;
    return entries.filter((e) =>
      [e.agent_id, e.action_type, e.authorization_result, e.reason, e.integrity_hash]
        .filter(Boolean)
        .some((v) => v!.toLowerCase().includes(q)),
    );
  }, [entries, search]);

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

        <Panel padded={false}>
          <div className="flex items-center gap-3 px-5 py-3 border-b border-border">
            <div className="relative flex-1 max-w-md">
              <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground/60" />
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search by action, reason, agent, or hash…"
                className="w-full pl-9 pr-3 py-1.5 text-sm bg-muted/50 border border-border rounded-md focus:outline-none focus:ring-2 focus:ring-ring/20"
              />
            </div>
            {filterAction && (
              <span className="flex items-center gap-1 text-xs">
                <span className="text-muted-foreground">filter:</span>
                <MonoChip>{filterAction}</MonoChip>
                <button
                  onClick={() => { sp.delete('action_type'); setSp(sp); }}
                  className="text-muted-foreground hover:text-foreground"
                >
                  clear
                </button>
              </span>
            )}
            <span className="text-xs text-muted-foreground font-mono ml-auto">
              {filtered.length}{filtered.length !== total && ` / ${total}`} rows
            </span>
          </div>

          {isLoading ? (
            <table className="data-table">
              <thead>
                <tr><th>When</th><th>Decision</th><th>Action</th><th>Agent</th><th className="num">Cost</th><th>Integrity</th></tr>
              </thead>
              <tbody>{[...Array(5)].map((_, i) => <LoadingRow key={i} cols={6} />)}</tbody>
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
            <table className="data-table">
              <thead>
                <tr>
                  <th>When</th>
                  <th>Decision</th>
                  <th>Action</th>
                  <th>Agent</th>
                  <th className="num">Cost</th>
                  <th>Integrity hash</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((e: LedgerEntry) => (
                  <tr key={e.id}>
                    <td className="text-xs font-mono text-muted-foreground whitespace-nowrap">{fmtDate(e.created_at)}</td>
                    <td><DecisionPill decision={e.authorization_result} /></td>
                    <td><MonoChip>{e.action_type}</MonoChip></td>
                    <td className="text-muted-foreground text-xs font-mono">{e.agent_id || '—'}</td>
                    <td className="num text-muted-foreground text-xs">{fmtUSD(e.cost_usd)}</td>
                    <td>
                      <MonoChip title={e.integrity_hash}>{short(e.integrity_hash)}</MonoChip>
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
