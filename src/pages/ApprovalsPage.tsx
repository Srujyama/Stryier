/**
 * Escalations — human-in-the-loop queue.
 *
 * Each row is an Escalation that fired from mcp/pipeline.run because either:
 *   - the scope said require_approval,
 *   - a governance policy fired with enforcement_action=pause, or
 *   - the tool was flagged requires_approval=True.
 *
 * Approving replays the original tool call via idempotency.mark_resuming().
 * Keyboard: j/k navigate, a approve, r reject, / focus search, esc clear.
 */

import { useEffect, useMemo, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Search, CheckCircle2, XCircle, Clock } from 'lucide-react';
import { governance, qk, type Escalation } from '../api/governance';
import { toast } from '../hooks/useToast';
import { usePageTitle } from '../hooks/usePageTitle';
import { fmtAgo, fmtLocal } from '../lib/utils';
import { PageHeader, Panel, DecisionPill, MonoChip, EmptyState, LoadingRow, KbdHint } from '../components/governance/Primitives';

type Tab = 'pending' | 'decided';

export default function ApprovalsPage() {
  usePageTitle('Escalations');
  const qc = useQueryClient();
  const [tab, setTab] = useState<Tab>('pending');
  const [search, setSearch] = useState('');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [notes, setNotes] = useState('');
  const searchRef = useRef<HTMLInputElement>(null);

  const { data: escalations = [], isLoading } = useQuery({
    queryKey: qk.escalations,
    queryFn: governance.listEscalations,
    refetchInterval: 10_000,
  });

  const decide = useMutation({
    mutationFn: async ({ id, action, notes }: { id: string; action: 'approve' | 'reject'; notes?: string }) => {
      return governance.decideEscalation(id, action, notes);
    },
    onSuccess: (resp, vars) => {
      toast({
        title: vars.action === 'approve' ? 'Approved' : 'Rejected',
        description: resp.replay
          ? `Replay: ${resp.replay.ok ? 'ok' : 'failed'} — ${resp.replay.reason || resp.replay.status || ''}`
          : undefined,
        variant: vars.action === 'approve' ? 'success' : 'warning',
      });
      qc.invalidateQueries({ queryKey: qk.escalations });
    },
    onError: (e: Error) => toast({ title: 'Decision failed', description: e.message, variant: 'destructive' }),
  });

  const { pending, decided } = useMemo(() => {
    const p: Escalation[] = [];
    const d: Escalation[] = [];
    for (const e of escalations) {
      if (e.status === 'pending' || e.status === 'partially_approved') p.push(e);
      else d.push(e);
    }
    return { pending: p, decided: d };
  }, [escalations]);

  const visible = useMemo(() => {
    const base = tab === 'pending' ? pending : decided;
    const q = search.trim().toLowerCase();
    if (!q) return base;
    return base.filter((e) =>
      [e.agent_name, e.action_type, e.reason, e.ledger_entry_id]
        .filter(Boolean)
        .some((v) => v!.toLowerCase().includes(q)),
    );
  }, [tab, pending, decided, search]);

  const selected = visible.find((e) => e.id === selectedId) || null;

  // Keyboard shortcuts
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      const tgt = e.target as HTMLElement;
      const inInput = tgt.tagName === 'INPUT' || tgt.tagName === 'TEXTAREA' || (tgt as HTMLElement).isContentEditable;
      if (e.key === '/') {
        e.preventDefault();
        searchRef.current?.focus();
        return;
      }
      if (e.key === 'Escape') {
        searchRef.current?.blur();
        setSelectedId(null);
        return;
      }
      if (inInput) return;
      if (visible.length === 0) return;
      const idx = selectedId ? visible.findIndex((v) => v.id === selectedId) : -1;
      if (e.key === 'j' || e.key === 'ArrowDown') {
        e.preventDefault();
        const next = visible[Math.min(visible.length - 1, Math.max(0, idx + 1))];
        if (next) setSelectedId(next.id);
      } else if (e.key === 'k' || e.key === 'ArrowUp') {
        e.preventDefault();
        const prev = visible[Math.max(0, idx - 1)];
        if (prev) setSelectedId(prev.id);
      } else if (e.key === 'a' && selected && tab === 'pending') {
        e.preventDefault();
        decide.mutate({ id: selected.id, action: 'approve', notes });
        setNotes('');
      } else if (e.key === 'r' && selected && tab === 'pending') {
        e.preventDefault();
        decide.mutate({ id: selected.id, action: 'reject', notes });
        setNotes('');
      }
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [visible, selectedId, selected, tab, decide, notes]);

  return (
    <div className="min-h-screen py-10 px-6 md:px-10">
      <div className="max-w-[1440px] mx-auto">
        <PageHeader
          eyebrow="Govern"
          title="Escalations"
          subtitle="Human-in-the-loop queue. Approving replays the original check_action via mcp/pipeline; rejecting writes an action_decided audit row."
          actions={
            <div className="hidden md:flex items-center gap-4 text-muted-foreground text-xs">
              <KbdHint keys={['j', 'k']} label="nav" />
              <KbdHint keys={['a']} label="approve" />
              <KbdHint keys={['r']} label="reject" />
              <KbdHint keys={['/']} label="search" />
            </div>
          }
        />

        <div className="grid grid-cols-1 lg:grid-cols-[1.3fr,1fr] gap-6">
          {/* ── Queue ─────────────────────────────────────────────────── */}
          <Panel padded={false}>
            <div className="flex items-center justify-between px-5 py-3 border-b border-border gap-3">
              <div className="flex items-center gap-1 bg-muted/50 p-0.5 rounded-md">
                <TabBtn active={tab === 'pending'} onClick={() => setTab('pending')}>
                  Pending <span className="ml-1 font-mono text-[10px] opacity-70">{pending.length}</span>
                </TabBtn>
                <TabBtn active={tab === 'decided'} onClick={() => setTab('decided')}>
                  Decided <span className="ml-1 font-mono text-[10px] opacity-70">{decided.length}</span>
                </TabBtn>
              </div>
              <div className="relative flex-1 max-w-sm">
                <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground/60" />
                <input
                  ref={searchRef}
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Filter queue"
                  className="w-full pl-9 pr-3 py-1.5 text-sm bg-muted/50 border border-border rounded-md focus:outline-none focus:ring-2 focus:ring-ring/20"
                />
              </div>
            </div>

            {isLoading ? (
              <table className="data-table">
                <tbody><LoadingRow cols={4} /><LoadingRow cols={4} /></tbody>
              </table>
            ) : visible.length === 0 ? (
              <EmptyState
                icon={<Clock size={28} />}
                title={tab === 'pending' ? 'No pending escalations' : 'No decided escalations'}
                body={
                  tab === 'pending'
                    ? "Escalations appear when a scope says require_approval or a policy pauses an action. Nothing queued right now."
                    : undefined
                }
              />
            ) : (
              <ul className="max-h-[600px] overflow-auto divide-y divide-border">
                {visible.map((e) => (
                  <li
                    key={e.id}
                    onClick={() => setSelectedId(e.id)}
                    className={`px-5 py-3 cursor-pointer transition-colors ${
                      selectedId === e.id ? 'bg-muted' : 'hover:bg-muted/50'
                    }`}
                  >
                    <div className="flex items-center gap-2 mb-1">
                      <DecisionPill decision={e.status || 'neutral'} />
                      <MonoChip>{e.action_type || '—'}</MonoChip>
                      <span className="text-xs text-muted-foreground ml-auto font-mono">{fmtAgo(e.created_at)}</span>
                    </div>
                    <div className="text-sm text-foreground">{e.agent_name || 'Agent'}</div>
                    {e.reason && (
                      <div className="text-xs text-muted-foreground mt-0.5 line-clamp-1">{e.reason}</div>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </Panel>

          {/* ── Detail ────────────────────────────────────────────────── */}
          {selected ? (
            <EscalationDetail
              escalation={selected}
              notes={notes}
              onNotesChange={setNotes}
              onDecide={(action) => {
                decide.mutate({ id: selected.id, action, notes });
                setNotes('');
              }}
              pending={decide.isPending}
              tab={tab}
            />
          ) : (
            <Panel>
              <EmptyState
                title="Select an escalation"
                body="Use j/k to navigate, a to approve, r to reject. Or click a row."
              />
            </Panel>
          )}
        </div>
      </div>
    </div>
  );
}

function TabBtn({
  active,
  onClick,
  children,
}: {
  active: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      onClick={onClick}
      className={`px-3 py-1 text-xs font-medium rounded transition-colors ${
        active ? 'bg-background text-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground'
      }`}
    >
      {children}
    </button>
  );
}

function EscalationDetail({
  escalation,
  notes,
  onNotesChange,
  onDecide,
  pending,
  tab,
}: {
  escalation: Escalation;
  notes: string;
  onNotesChange: (v: string) => void;
  onDecide: (action: 'approve' | 'reject') => void;
  pending: boolean;
  tab: Tab;
}) {
  const detail = escalation.action_detail || {};
  return (
    <Panel
      title={
        <div className="flex items-center gap-2">
          <DecisionPill decision={escalation.status || 'neutral'} />
          <span>{escalation.action_type || 'Action'}</span>
        </div>
      }
      subtitle={<>agent: {escalation.agent_name || '—'}</>}
    >
      <dl className="space-y-3 text-sm mb-6">
        {escalation.reason && (
          <div>
            <dt className="page-eyebrow mb-1">Reason</dt>
            <dd className="text-foreground">{escalation.reason}</dd>
          </div>
        )}
        {escalation.llm_advisor && escalation.llm_advisor.text && (
          <div>
            <dt className="page-eyebrow mb-1 flex items-center gap-2">
              AI reviewer note
              <span
                className={
                  'px-1.5 py-0.5 rounded text-[10px] font-medium uppercase tracking-wide ' +
                  (escalation.llm_advisor.risk === 'high'
                    ? 'bg-[color:var(--decision-deny)]/15 text-[color:var(--decision-deny)]'
                    : escalation.llm_advisor.risk === 'medium'
                    ? 'bg-amber-500/15 text-amber-600 dark:text-amber-400'
                    : 'bg-[color:var(--decision-allow)]/15 text-[color:var(--decision-allow)]')
                }
              >
                {escalation.llm_advisor.risk}
              </span>
            </dt>
            <dd className="text-foreground italic border-l-2 border-border pl-3">
              {escalation.llm_advisor.text}
              <div className="text-[11px] text-muted-foreground mt-1 not-italic">
                Advisory only — the binding decision is the deterministic rule above.
                Generated by {escalation.llm_advisor.model}.
              </div>
            </dd>
          </div>
        )}
        {escalation.ledger_entry_id && (
          <div>
            <dt className="page-eyebrow mb-1">Ledger entry</dt>
            <dd><MonoChip>{escalation.ledger_entry_id}</MonoChip></dd>
          </div>
        )}
        {escalation.required_approvals != null && (
          <div>
            <dt className="page-eyebrow mb-1">Approvals</dt>
            <dd className="font-mono text-muted-foreground">
              {escalation.current_approvals ?? 0} / {escalation.required_approvals}
            </dd>
          </div>
        )}
        {escalation.expires_at && (
          <div>
            <dt className="page-eyebrow mb-1">Expires</dt>
            <dd className="font-mono text-muted-foreground">
              {fmtLocal(escalation.expires_at, { dateStyle: 'medium', timeStyle: 'short' })}
            </dd>
          </div>
        )}
        {Object.keys(detail).length > 0 && (
          <div>
            <dt className="page-eyebrow mb-1">Action detail</dt>
            <dd>
              <pre className="code-block !text-[11px] mt-1">{JSON.stringify(detail, null, 2)}</pre>
            </dd>
          </div>
        )}
      </dl>

      {tab === 'pending' && escalation.status === 'pending' && (
        <div className="border-t border-border pt-5 space-y-3">
          <textarea
            value={notes}
            onChange={(e) => onNotesChange(e.target.value)}
            placeholder="Notes (required for rejection, optional for approval)"
            rows={2}
            className="w-full px-3 py-2 text-sm bg-muted/50 border border-border rounded-md focus:outline-none focus:ring-2 focus:ring-ring/20 resize-none"
          />
          <div className="flex items-center gap-2">
            <button
              onClick={() => onDecide('approve')}
              disabled={pending}
              className="flex-1 inline-flex items-center justify-center gap-1.5 px-4 py-2 text-sm font-medium rounded-md bg-[color:var(--decision-allow)] text-white hover:opacity-90 disabled:opacity-50 transition-opacity"
            >
              <CheckCircle2 size={14} /> Approve
              <span className="kbd !bg-white/10 !border-white/20 text-white/80">a</span>
            </button>
            <button
              onClick={() => onDecide('reject')}
              disabled={pending || !notes.trim()}
              title={!notes.trim() ? 'Rejection requires a note' : undefined}
              className="flex-1 inline-flex items-center justify-center gap-1.5 px-4 py-2 text-sm font-medium rounded-md border border-border hover:bg-muted disabled:opacity-50 transition-colors"
            >
              <XCircle size={14} /> Reject
              <span className="kbd">r</span>
            </button>
          </div>
        </div>
      )}
    </Panel>
  );
}
