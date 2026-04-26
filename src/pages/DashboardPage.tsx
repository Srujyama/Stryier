/**
 * Dashboard — governance overview.
 *
 * Top: live decision feed from /api/governance/ledger (polled every 5s).
 * Cards: governance score · pending escalations · spend MTD · active policies.
 * Below: per-agent risk bar + signal cards.
 *
 * Every tile maps to a real backend endpoint. No fake data.
 */

import { useMemo } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { ArrowUpRight, AlertTriangle, ShieldCheck, CircleDollarSign, Activity } from 'lucide-react';
import { authedFetch } from '../lib/authedFetch';
import { governance, qk } from '../api/governance';
import { PageHeader, Panel, Stat, DecisionPill, MonoChip, EmptyState } from '../components/governance/Primitives';
import { usePageTitle } from '../hooks/usePageTitle';
import { cn } from '../lib/utils';

// ── Types ────────────────────────────────────────────────────────────────────

interface DashboardAgg {
  governance_score?: number;
  pending_escalations?: number;
  active_policies?: number;
  active_scopes?: number;
  agents_registered?: number;
  budget_summary?: {
    spend_mtd?: number;
    budget_mtd?: number;
    pct_consumed?: number;
  };
  risk_distribution?: Record<string, number>;
  recent_violations?: Array<{ id: string; policy_name?: string; action_type?: string; created_at: string }>;
}

interface DecisionFeedRow {
  id: string;
  agent_id?: string;
  agent_name?: string;
  tool?: string;
  action_type?: string;
  decision?: string;
  result?: string;
  status?: string;
  reason?: string;
  cost_usd?: number;
  created_at?: string;
  ledger_entry_id?: string;
}

// ── Helpers ─────────────────────────────────────────────────────────────────

function fmtUSD(n: number | undefined) {
  if (n == null || isNaN(n)) return '—';
  if (n >= 1000) return '$' + (n / 1000).toFixed(1) + 'k';
  return '$' + n.toFixed(2);
}

function fmtAgo(iso?: string) {
  if (!iso) return '';
  const t = new Date(iso).getTime();
  const s = Math.max(0, (Date.now() - t) / 1000);
  if (s < 60) return `${Math.floor(s)}s`;
  if (s < 3600) return `${Math.floor(s / 60)}m`;
  if (s < 86400) return `${Math.floor(s / 3600)}h`;
  return `${Math.floor(s / 86400)}d`;
}

// ── Page ────────────────────────────────────────────────────────────────────

export default function DashboardPage() {
  usePageTitle('Dashboard');

  const { data: agg, isLoading: aggLoading } = useQuery({
    queryKey: qk.dashboardSummary,
    queryFn: async (): Promise<DashboardAgg> => {
      try {
        return (await governance.dashboardSummary()) as DashboardAgg;
      } catch {
        return {};
      }
    },
  });

  // Recent decisions — polled so the feed feels live.
  const { data: feed } = useQuery({
    queryKey: ['dashboard', 'decision-feed'],
    queryFn: async (): Promise<DecisionFeedRow[]> => {
      // Live decision feed = the per-user accountability ledger, newest first.
      // Earlier code pointed at ``/api/audit/recent`` which (a) didn't exist on the
      // backend (the closest real route is ``/api/audit`` — different shape) and
      // (b) wouldn't have surfaced MCP decisions even if it did, since AuditLog
      // tracks CRUD operations on the user's own resources, not agent tool calls.
      // The right source is the AccountabilityLedger, surfaced at /api/governance/ledger.
      try {
        const r = await authedFetch<{ entries?: DecisionFeedRow[] }>(
          '/api/governance/ledger?limit=25',
        );
        return r.entries ?? [];
      } catch {
        return [];
      }
    },
    refetchInterval: 5000,
    refetchIntervalInBackground: false,
  });

  const score = agg?.governance_score ?? null;
  const pending = agg?.pending_escalations ?? 0;
  const activePolicies = agg?.active_policies ?? 0;
  const spendMtd = agg?.budget_summary?.spend_mtd ?? 0;
  const budgetMtd = agg?.budget_summary?.budget_mtd ?? 0;
  const pctConsumed = budgetMtd > 0 ? Math.round((spendMtd / budgetMtd) * 100) : 0;

  const risk = useMemo(() => {
    const d = agg?.risk_distribution || {};
    const total = Object.values(d).reduce((a, b) => a + (Number(b) || 0), 0);
    return { high: Number(d.high || 0), medium: Number(d.medium || 0), low: Number(d.low || 0), total };
  }, [agg]);

  return (
    <div className="min-h-screen py-10 px-6 md:px-10">
      <div className="max-w-[1280px] mx-auto">
        <PageHeader
          eyebrow="Control plane"
          title={<><span className="text-muted-foreground/60">The state of</span> your governance</>}
          subtitle="Every decision routed through mcp/pipeline. Every row hash-chained, every call attested."
          actions={
            <Link
              to="/register-agent"
              className="inline-flex items-center gap-1.5 text-sm font-medium px-4 py-2 rounded-md bg-primary text-primary-foreground hover:opacity-90 transition-opacity"
            >
              Register agent <ArrowUpRight size={14} />
            </Link>
          }
        />

        {/* ── Stat row ───────────────────────────────────────────────────── */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 mb-10">
          <StatPanel
            value={aggLoading ? '—' : score != null ? `${score}` : '—'}
            label="Governance score"
            delta={aggLoading ? '' : score != null ? '/ 100' : 'awaiting data'}
          />
          <StatPanel
            value={aggLoading ? '—' : String(pending)}
            label="Pending escalations"
            delta={pending > 0 ? <Link to="/approvals" className="underline underline-offset-2">review queue</Link> : 'none waiting'}
            deltaDir={pending > 0 ? 'down' : 'neutral'}
          />
          <StatPanel
            value={aggLoading ? '—' : fmtUSD(spendMtd)}
            label="Spend MTD"
            delta={budgetMtd > 0 ? `${pctConsumed}% of ${fmtUSD(budgetMtd)}` : 'no budget set'}
            deltaDir={pctConsumed > 80 ? 'down' : 'neutral'}
          />
          <StatPanel
            value={aggLoading ? '—' : String(activePolicies)}
            label="Active policies"
            delta={<Link to="/policies" className="underline underline-offset-2">manage</Link>}
          />
        </div>

        {/* ── Decision feed + Risk split ─────────────────────────────────── */}
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 mb-10">
          <Panel
            className="lg:col-span-2"
            title={
              <div className="flex items-center gap-2">
                <span className="live-dot" aria-hidden="true" />
                <span>Live decisions</span>
                <span className="text-xs font-normal text-muted-foreground">· polled every 5s</span>
              </div>
            }
            actions={
              <Link to="/audit" className="text-xs text-muted-foreground hover:text-foreground transition-colors inline-flex items-center gap-1">
                open decision log <ArrowUpRight size={12} />
              </Link>
            }
            padded={false}
          >
            <DecisionFeed rows={feed || []} agentsRegistered={agg?.agents_registered ?? 0} />
          </Panel>

          <Panel
            title="Risk by agent"
            actions={
              <Link to="/risk" className="text-xs text-muted-foreground hover:text-foreground transition-colors inline-flex items-center gap-1">
                detail <ArrowUpRight size={12} />
              </Link>
            }
          >
            <RiskSplit risk={risk} />
          </Panel>
        </div>

        {/* ── Signals row ────────────────────────────────────────────────── */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
          <SignalCard
            icon={<ShieldCheck size={16} />}
            label="Scopes in force"
            value={aggLoading ? '—' : String(agg?.active_scopes ?? 0)}
            to="/scopes"
          />
          <SignalCard
            icon={<CircleDollarSign size={16} />}
            label="Agents registered"
            value={aggLoading ? '—' : String(agg?.agents_registered ?? 0)}
            to="/ai-registry"
          />
          <SignalCard
            icon={<AlertTriangle size={16} />}
            label="Recent violations"
            value={aggLoading ? '—' : String((agg?.recent_violations || []).length)}
            to="/audit?filter=violation"
          />
        </div>
      </div>
    </div>
  );
}

// ── StatPanel ─────────────────────────────────────────────────────────────

function StatPanel({
  value,
  label,
  delta,
  deltaDir,
}: {
  value: React.ReactNode;
  label: React.ReactNode;
  delta?: React.ReactNode;
  deltaDir?: 'up' | 'down' | 'neutral';
}) {
  return (
    <div className="panel">
      <div className="px-6 py-7">
        <Stat value={value} label={label} delta={delta} deltaDir={deltaDir} />
      </div>
    </div>
  );
}

// ── DecisionFeed ────────────────────────────────────────────────────────────

function DecisionFeed({
  rows,
  agentsRegistered,
}: {
  rows: DecisionFeedRow[];
  agentsRegistered: number;
}) {
  if (rows.length === 0) {
    // Zero agents, zero decisions → point them to Register.
    if (agentsRegistered === 0) {
      return (
        <EmptyState
          icon={<Activity size={28} />}
          title="No agents registered yet"
          body="Register an MCP client to start governing tool calls. Every decision lands here within seconds."
          action={
            <Link
              to="/register-agent"
              className="inline-flex items-center gap-1.5 text-sm font-medium px-4 py-2 rounded-md bg-primary text-primary-foreground hover:opacity-90"
            >
              Register agent <ArrowUpRight size={14} />
            </Link>
          }
        />
      );
    }
    // Agents exist but no decisions → show the check_action example so they
    // can see what a live call looks like. The bearer is shown once at
    // create/rotate time and is not recoverable later — we print a token
    // placeholder and route them to /register-agent for rotation.
    return (
      <div className="p-5">
        <div className="mb-4">
          <div className="text-sm font-medium text-foreground">
            Your agent hasn't called stryda.check_action yet
          </div>
          <p className="text-xs text-muted-foreground mt-1">
            Paste this into your agent's tool loop to authorize a call. Replace
            YOUR_BEARER with the token captured when you registered — or{' '}
            <Link
              to="/register-agent"
              className="underline underline-offset-2 text-foreground"
            >
              rotate
            </Link>{' '}
            to mint a fresh one.
          </p>
        </div>
        <pre className="code-block text-[11px] leading-relaxed whitespace-pre overflow-x-auto">
{`curl -sS -X POST https://stryda.ai/api/mcp \\
  -H "Authorization: Bearer YOUR_BEARER" \\
  -H "Content-Type: application/json" \\
  -d '{
    "jsonrpc": "2.0",
    "id": 1,
    "method": "tools/call",
    "params": {
      "name": "stryda.check_action",
      "arguments": {
        "tool": "google_calendar.create_event",
        "action_type": "calendar_write",
        "args": { "title": "Demo" }
      }
    }
  }'`}
        </pre>
        <div className="mt-3 flex items-center gap-3 text-xs text-muted-foreground">
          <Link
            to="/register-agent"
            className="underline underline-offset-2 hover:text-foreground"
          >
            Full walkthrough
          </Link>
          <span aria-hidden="true">·</span>
          <span>Decisions appear here within seconds of the first call.</span>
        </div>
      </div>
    );
  }
  return (
    <ul className="divide-y divide-border max-h-[420px] overflow-auto">
      {rows.map((r) => {
        const dec = (r.decision || r.result || r.status || 'neutral').toLowerCase();
        const cost = typeof r.cost_usd === 'number' ? r.cost_usd : 0;
        return (
          <li key={r.id} className="flex items-center gap-3 px-5 py-2.5 hover:bg-muted/50 transition-colors">
            <DecisionPill decision={dec} />
            <MonoChip title={r.tool}>{r.tool || r.action_type || '—'}</MonoChip>
            <span className="text-xs text-muted-foreground truncate flex-1">{r.agent_name || r.agent_id || '—'}</span>
            {cost > 0 && (
              <span className="text-[11px] font-mono text-muted-foreground tabular-nums">{fmtUSD(cost)}</span>
            )}
            <span className="text-[11px] font-mono text-muted-foreground/70 tabular-nums w-10 text-right">
              {fmtAgo(r.created_at)}
            </span>
          </li>
        );
      })}
    </ul>
  );
}

// ── RiskSplit ───────────────────────────────────────────────────────────────

function RiskSplit({ risk }: { risk: { high: number; medium: number; low: number; total: number } }) {
  const { high, medium, low, total } = risk;
  if (total === 0) {
    return (
      <p className="text-sm text-muted-foreground">
        No risk assessments yet. Run an assessment on any registered agent from{' '}
        <Link to="/risk" className="underline underline-offset-2">Risk</Link>.
      </p>
    );
  }
  const pct = (n: number) => Math.round((n / total) * 100);
  return (
    <div>
      <div className="flex h-2 rounded-full overflow-hidden mb-4">
        {high > 0 && <div style={{ width: `${pct(high)}%`, background: 'var(--decision-deny)' }} />}
        {medium > 0 && <div style={{ width: `${pct(medium)}%`, background: 'var(--decision-escalate)' }} />}
        {low > 0 && <div style={{ width: `${pct(low)}%`, background: 'var(--decision-allow)' }} />}
      </div>
      <dl className="space-y-2.5 text-sm">
        <RiskRow color="var(--decision-deny)" label="High" n={high} pct={pct(high)} />
        <RiskRow color="var(--decision-escalate)" label="Medium" n={medium} pct={pct(medium)} />
        <RiskRow color="var(--decision-allow)" label="Low" n={low} pct={pct(low)} />
      </dl>
    </div>
  );
}

function RiskRow({ color, label, n, pct }: { color: string; label: string; n: number; pct: number }) {
  return (
    <div className="flex items-center gap-3">
      <span className="w-2 h-2 rounded-full shrink-0" style={{ background: color }} aria-hidden="true" />
      <span className="text-foreground flex-1">{label}</span>
      <span className="font-mono text-muted-foreground tabular-nums">{n}</span>
      <span className="font-mono text-muted-foreground/60 tabular-nums w-10 text-right">{pct}%</span>
    </div>
  );
}

// ── SignalCard ─────────────────────────────────────────────────────────────

function SignalCard({
  icon,
  label,
  value,
  to,
}: {
  icon: React.ReactNode;
  label: string;
  value: string;
  to: string;
}) {
  return (
    <Link
      to={to}
      className={cn(
        'panel flex items-center justify-between gap-4 px-6 py-5 group',
        'hover:border-foreground/30 transition-colors',
      )}
    >
      <div className="flex items-center gap-3">
        <span className="text-muted-foreground group-hover:text-foreground transition-colors">{icon}</span>
        <div>
          <div className="text-[10px] uppercase tracking-[0.1em] text-muted-foreground font-mono">{label}</div>
          <div className="text-xl mt-0.5" style={{ fontFamily: 'var(--font-serif)' }}>{value}</div>
        </div>
      </div>
      <ArrowUpRight size={14} className="text-muted-foreground group-hover:text-foreground transition-colors" />
    </Link>
  );
}
