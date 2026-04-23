import { useEffect, useState, useMemo } from 'react';
import { useParams, Link } from 'react-router-dom';
import {
  ArrowLeft,
  Copy,
  Check,
  Shield,
  Activity,
  Clock,
  DollarSign,
  AlertTriangle,
  Users,
  FileText,
  Fingerprint,
  ExternalLink,
  Filter,
  Loader2,
  Award,
  ChevronRight,
  BarChart3,
} from 'lucide-react';
import { authedFetch } from '../lib/authedFetch';
import { toast } from '../hooks/useToast';
import { usePageTitle } from '../hooks/usePageTitle';
import { Badge } from '../components/ui/badge';
import { Button } from '../components/ui/button';
import { Progress } from '../components/ui/progress';
import { Tabs, TabsList, TabsTrigger, TabsContent } from '../components/ui/tabs';
import { cn } from '../lib/utils';
import LedgerDetailPanel from '../components/governance/LedgerDetailPanel';
import type {
  GovernanceAgent,
  LedgerEntry,
  LedgerResult,
  GovernanceEscalation,
  EscalationStatus,
  ReputationTier,
  AgentStatus,
  SourcePlatform,
} from '../api/types';

/* ═══════════════════════════════════════════════════════════════
   Helpers
   ═══════════════════════════════════════════════════════════════ */

function formatDate(iso: string) {
  return new Date(iso).toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
}

function formatDatetime(iso: string) {
  return new Date(iso).toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function formatCost(n: number) {
  if (n === 0) return '$0.00';
  if (n < 0.01) return `$${n.toFixed(4)}`;
  if (n < 1) return `$${n.toFixed(3)}`;
  return `$${n.toFixed(2)}`;
}

function formatDuration(ms: number) {
  if (ms < 1000) return `${ms}ms`;
  if (ms < 60_000) return `${(ms / 1000).toFixed(1)}s`;
  const min = Math.floor(ms / 60_000);
  const sec = Math.round((ms % 60_000) / 1000);
  return `${min}m ${sec}s`;
}

function formatNumber(n: number) {
  return n.toLocaleString();
}

/* ── Status colors ── */

function statusStyle(status: AgentStatus | string | undefined | null): { bg: string; text: string; label: string } {
  // Neutral fallback for unknown / null / legacy values (e.g. backend
  // returning "inactive" from the registry backfill). Prevents the
  // Agent detail page crashing with "Cannot read properties of
  // undefined (reading 'bg')" when the status enum drifts.
  const neutral = { bg: 'var(--stryda-bg2)', text: 'var(--stryda-ink2)', label: 'Unknown' };
  switch (status) {
    case 'active':
      return { bg: 'var(--stryda-green-bg)', text: 'var(--stryda-green)', label: 'Active' };
    case 'paused':
    case 'inactive':
      return { bg: 'var(--stryda-amber-bg)', text: 'var(--stryda-amber)', label: status === 'inactive' ? 'Inactive' : 'Paused' };
    case 'suspended':
      return { bg: 'var(--stryda-red-bg)', text: 'var(--stryda-red)', label: 'Suspended' };
    default:
      return neutral;
  }
}

function platformLabel(p: SourcePlatform) {
  const map: Record<SourcePlatform, string> = { zapier: 'Zapier', n8n: 'n8n', make: 'Make', gumloop: 'Gumloop', elevenlabs: 'ElevenLabs', webhook: 'Webhook' };
  return map[p] || p;
}

function complianceColor(score: number) {
  if (score >= 90) return 'var(--stryda-green)';
  if (score >= 70) return 'var(--stryda-amber)';
  return 'var(--stryda-red)';
}

function complianceBg(score: number) {
  if (score >= 90) return 'var(--stryda-green-bg)';
  if (score >= 70) return 'var(--stryda-amber-bg)';
  return 'var(--stryda-red-bg)';
}

function tierStyle(tier: ReputationTier | string | undefined | null): { bg: string; text: string; label: string } {
  // Fallback catches the case where the backend (registry backfill)
  // doesn't populate reputation_tier on an MCP client — crashed the
  // page pre-fix with "Cannot read properties of undefined".
  const neutral = { bg: 'var(--stryda-bg2)', text: 'var(--stryda-ink3)', label: 'New' };
  switch (tier) {
    case 'new':
      return neutral;
    case 'established':
      return { bg: 'var(--stryda-blue-bg)', text: 'var(--stryda-blue)', label: 'Established' };
    case 'trusted':
      return { bg: 'var(--stryda-green-bg)', text: 'var(--stryda-green)', label: 'Trusted' };
    case 'verified':
      return { bg: 'var(--stryda-amber-bg)', text: 'var(--stryda-amber)', label: 'Verified' };
    case 'certified':
      return { bg: '#F3E8FF', text: '#6B21A8', label: 'Certified' };
    default:
      return neutral;
  }
}

function resultBadgeStyle(result: LedgerResult) {
  switch (result) {
    case 'authorized':
      return { bg: 'var(--stryda-green-bg)', text: 'var(--stryda-green)' };
    case 'denied':
      return { bg: 'var(--stryda-red-bg)', text: 'var(--stryda-red)' };
    case 'escalated':
      return { bg: 'var(--stryda-amber-bg)', text: 'var(--stryda-amber)' };
    case 'rate_limited':
      return { bg: 'var(--stryda-amber-bg)', text: 'var(--stryda-amber)' };
    case 'budget_exceeded':
      return { bg: 'var(--stryda-red-bg)', text: 'var(--stryda-red)' };
    default:
      return { bg: 'var(--stryda-bg2)', text: 'var(--stryda-ink2)' };
  }
}

function escalationStatusStyle(status: EscalationStatus | string | undefined | null) {
  switch (status) {
    case 'pending':
      return { bg: 'var(--stryda-amber-bg)', text: 'var(--stryda-amber)' };
    case 'approved':
      return { bg: 'var(--stryda-green-bg)', text: 'var(--stryda-green)' };
    case 'rejected':
      return { bg: 'var(--stryda-red-bg)', text: 'var(--stryda-red)' };
    case 'expired':
      return { bg: 'var(--stryda-bg2)', text: 'var(--stryda-ink3)' };
    default:
      // Neutral fallback so an unknown enum value never crashes the page.
      return { bg: 'var(--stryda-bg2)', text: 'var(--stryda-ink2)' };
  }
}

const tierOrder: ReputationTier[] = ['new', 'established', 'trusted', 'verified', 'certified'];

function tierProgress(tier: ReputationTier) {
  const idx = tierOrder.indexOf(tier);
  return ((idx + 1) / tierOrder.length) * 100;
}

function nextTier(tier: ReputationTier): string | null {
  const idx = tierOrder.indexOf(tier);
  if (idx >= tierOrder.length - 1) return null;
  return tierOrder[idx + 1].charAt(0).toUpperCase() + tierOrder[idx + 1].slice(1);
}

/* ── Copy button ── */

function CopyHash({ text }: { text: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <button
      onClick={() => { navigator.clipboard.writeText(text).catch(() => {}); setCopied(true); toast({ title: 'Copied to clipboard', variant: 'success', duration: 2000 }); setTimeout(() => setCopied(false), 2000); }}
      className="inline-flex items-center gap-1 text-xs transition-opacity hover:opacity-70"
      style={{ color: 'var(--stryda-ink3)' }}
      title="Copy full identity hash"
    >
      {copied ? <Check size={12} /> : <Copy size={12} />}
      {copied ? 'Copied' : 'Copy'}
    </button>
  );
}

/* ── Section card ── */

function GovCard({ children, className }: { children: React.ReactNode; className?: string }) {
  return (
    <div
      className={cn('rounded-xl p-5', className)}
      style={{
        backgroundColor: 'var(--stryda-surface)',
        border: '1px solid var(--stryda-border)',
      }}
    >
      {children}
    </div>
  );
}

function SectionLabel({ children }: { children: React.ReactNode }) {
  return (
    <h3
      className="text-[11px] font-semibold tracking-widest uppercase mb-3"
      style={{ color: 'var(--stryda-ink3)', fontFamily: 'var(--sans)' }}
    >
      {children}
    </h3>
  );
}

/* ═══════════════════════════════════════════════════════════════
   Main Component
   ═══════════════════════════════════════════════════════════════ */

export default function AgentDetailPage() {
  usePageTitle('Agent Details');
  const { id } = useParams<{ id: string }>();

  const [agent, setAgent] = useState<GovernanceAgent | null>(null);
  const [ledger, setLedger] = useState<LedgerEntry[]>([]);
  const [escalations, setEscalations] = useState<GovernanceEscalation[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Ledger panel
  const [selectedEntry, setSelectedEntry] = useState<LedgerEntry | null>(null);
  const [panelOpen, setPanelOpen] = useState(false);

  // Filters
  const [ledgerResultFilter, setLedgerResultFilter] = useState<LedgerResult | 'all'>('all');
  const [escalationStatusFilter, setEscalationStatusFilter] = useState<EscalationStatus | 'all'>('all');

  useEffect(() => {
    if (!id) return;
    setLoading(true);
    setError(null);

    Promise.all([
      authedFetch<GovernanceAgent>(`/api/governance/registry/${id}`).catch(() => null),
      authedFetch<LedgerEntry[] | { items: LedgerEntry[] }>(`/api/governance/ledger?agent_id=${id}`).catch(() => []),
      authedFetch<GovernanceEscalation[] | { items: GovernanceEscalation[] }>(`/api/governance/escalations?agent_id=${id}`).catch(() => []),
    ]).then(([agentData, ledgerData, escalationData]) => {
      setAgent(agentData);
      const rawLedger = Array.isArray(ledgerData) ? ledgerData : (ledgerData as { items: LedgerEntry[] })?.items ?? [];
      setLedger(rawLedger.map((e: LedgerEntry) => ({
        ...e,
        result: e.result ?? e.authorization_result ?? 'denied',
        reason: e.reason ?? e.authorization_reason ?? '',
        cost: e.cost ?? e.cost_usd ?? 0,
      } as LedgerEntry)));
      setEscalations(Array.isArray(escalationData) ? escalationData : (escalationData as { items: GovernanceEscalation[] })?.items ?? []);
    }).catch((err) => {
      setError(err instanceof Error ? err.message : 'Failed to load agent details');
    }).finally(() => {
      setLoading(false);
    });
  }, [id]);

  /* ── Derived data ── */

  const filteredLedger = useMemo(() => {
    if (ledgerResultFilter === 'all') return ledger;
    return ledger.filter((e) => e.result === ledgerResultFilter);
  }, [ledger, ledgerResultFilter]);

  const filteredEscalations = useMemo(() => {
    if (escalationStatusFilter === 'all') return escalations;
    return escalations.filter((e) => e.status === escalationStatusFilter);
  }, [escalations, escalationStatusFilter]);

  const avgResolutionTime = useMemo(() => {
    const resolved = escalations.filter((e) => e.resolution_time_ms != null);
    if (resolved.length === 0) return null;
    const avg = resolved.reduce((sum, e) => sum + (e.resolution_time_ms ?? 0), 0) / resolved.length;
    return formatDuration(avg);
  }, [escalations]);

  /* ── Loading / Error ── */

  if (loading) {
    return (
      <div
        className="min-h-screen flex items-center justify-center"
        style={{ backgroundColor: 'var(--stryda-bg)' }}
      >
        <Loader2 size={32} className="animate-spin" style={{ color: 'var(--stryda-ink3)' }} />
      </div>
    );
  }

  if (error || !agent) {
    return (
      <div
        className="min-h-screen flex flex-col items-center justify-center gap-4"
        style={{ backgroundColor: 'var(--stryda-bg)' }}
      >
        <AlertTriangle size={40} style={{ color: 'var(--stryda-amber)' }} />
        <p style={{ color: 'var(--stryda-ink2)', fontFamily: 'var(--sans)' }}>
          {error || 'Agent not found'}
        </p>
        <Link to="/ai-registry">
          <Button variant="outline" size="sm" className="gap-1.5">
            <ArrowLeft size={14} /> Back to Agents
          </Button>
        </Link>
      </div>
    );
  }

  const ss = statusStyle(agent.status);
  const ts = tierStyle(agent.reputation_tier);

  return (
    <div
      className="min-h-screen"
      style={{ backgroundColor: 'var(--stryda-bg)', fontFamily: 'var(--sans)' }}
    >
      {/* ═══ Header ═══ */}
      <header
        className="border-b px-6 py-6 lg:px-10"
        style={{ backgroundColor: 'var(--stryda-surface)', borderColor: 'var(--stryda-border)' }}
      >
        <div className="max-w-6xl mx-auto">
          {/* Back link */}
          <Link
            to="/agents"
            className="inline-flex items-center gap-1.5 text-xs font-medium mb-4 transition-opacity hover:opacity-70"
            style={{ color: 'var(--stryda-ink3)' }}
          >
            <ArrowLeft size={14} /> All Agents
          </Link>

          <div className="flex flex-col lg:flex-row lg:items-start lg:justify-between gap-5">
            {/* Left: Name + badges */}
            <div className="space-y-3">
              <div className="flex items-center gap-3 flex-wrap">
                <h1
                  className="text-3xl lg:text-4xl font-light tracking-tight"
                  style={{ fontFamily: 'var(--serif)', color: 'var(--stryda-ink)' }}
                >
                  {agent.name}
                </h1>
                <span
                  className="inline-flex items-center px-2.5 py-1 rounded-full text-xs font-semibold"
                  style={{ backgroundColor: ss.bg, color: ss.text }}
                >
                  {ss.label}
                </span>
                <span
                  className="inline-flex items-center px-2.5 py-1 rounded-full text-xs font-medium"
                  style={{ backgroundColor: 'var(--stryda-bg2)', color: 'var(--stryda-ink2)' }}
                >
                  {platformLabel(agent.source_platform)}
                </span>
              </div>

              <div className="flex items-center gap-3 flex-wrap">
                {/* Reputation tier */}
                <span
                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-semibold"
                  style={{ backgroundColor: ts.bg, color: ts.text }}
                >
                  <Award size={11} /> {ts.label}
                </span>
                {/* Identity hash */}
                <span className="flex items-center gap-2">
                  <code
                    className="text-xs"
                    style={{ fontFamily: 'var(--mono)', color: 'var(--stryda-ink2)' }}
                  >
                    {agent.identity_hash.slice(0, 16)}...
                  </code>
                  <CopyHash text={agent.identity_hash} />
                </span>
              </div>

              {/* Stats line */}
              <p className="text-xs" style={{ color: 'var(--stryda-ink3)' }}>
                Created {formatDate(agent.created_at)} &middot; {formatNumber(agent.total_runs)} runs &middot; {formatCost(agent.total_cost)} total
              </p>
            </div>

            {/* Right: Compliance score */}
            <div
              className="flex flex-col items-center justify-center px-6 py-4 rounded-xl shrink-0"
              style={{ backgroundColor: complianceBg(agent.compliance_score) }}
            >
              <span
                className="text-4xl font-bold tabular-nums"
                style={{ fontFamily: 'var(--mono)', color: complianceColor(agent.compliance_score) }}
              >
                {agent.compliance_score}
              </span>
              <span
                className="text-[10px] font-semibold uppercase tracking-widest mt-1"
                style={{ color: complianceColor(agent.compliance_score) }}
              >
                Compliance
              </span>
            </div>
          </div>
        </div>
      </header>

      {/* ═══ Tabs ═══ */}
      <div className="max-w-6xl mx-auto px-6 lg:px-10 py-6">
        <Tabs defaultValue="overview" className="space-y-6">
          <TabsList
            className="inline-flex h-10 items-center gap-1 rounded-lg p-1"
            style={{ backgroundColor: 'var(--stryda-bg2)' }}
          >
            <TabsTrigger value="overview" className="gap-1.5 text-xs data-[state=active]:shadow-sm">
              <Activity size={13} /> Overview
            </TabsTrigger>
            <TabsTrigger value="ledger" className="gap-1.5 text-xs data-[state=active]:shadow-sm">
              <FileText size={13} /> Ledger
            </TabsTrigger>
            <TabsTrigger value="escalations" className="gap-1.5 text-xs data-[state=active]:shadow-sm">
              <AlertTriangle size={13} /> Escalations
            </TabsTrigger>
            <TabsTrigger value="identity" className="gap-1.5 text-xs data-[state=active]:shadow-sm">
              <Fingerprint size={13} /> Identity
            </TabsTrigger>
          </TabsList>

          {/* ── TAB: Overview ── */}
          <TabsContent value="overview" className="space-y-6 animate-fade-in">
            {/* Activity chart placeholder */}
            <GovCard>
              <SectionLabel>Activity (Last 30 Days)</SectionLabel>
              <div className="flex items-end gap-[3px] h-24">
                {((agent.daily_activity?.length ?? 0) > 0
                  ? agent.daily_activity!.slice(-30)
                  : Array.from({ length: 30 }, (_, i) => ({ date: '', count: Math.floor(Math.random() * 20) }))
                ).map((d, i) => {
                  const max = Math.max(...((agent.daily_activity?.length ?? 0) > 0 ? agent.daily_activity! : [{ count: 20 }]).map(x => x.count), 1);
                  const h = Math.max((d.count / max) * 100, 4);
                  return (
                    <div
                      key={i}
                      className="flex-1 rounded-sm transition-all hover:opacity-80"
                      style={{
                        height: `${h}%`,
                        backgroundColor: d.count > 0 ? 'var(--stryda-green)' : 'var(--stryda-border)',
                        opacity: d.count > 0 ? 0.6 + (d.count / max) * 0.4 : 0.3,
                      }}
                      title={d.date ? `${d.date}: ${d.count} actions` : `${d.count} actions`}
                    />
                  );
                })}
              </div>
            </GovCard>

            <div className="grid md:grid-cols-2 gap-5">
              {/* Current scope */}
              <GovCard>
                <SectionLabel>Current Scope</SectionLabel>
                <p className="text-sm font-semibold mb-1" style={{ color: 'var(--stryda-ink)' }}>
                  {agent.scope_name}
                </p>
                <p className="text-xs leading-relaxed mb-3" style={{ color: 'var(--stryda-ink2)' }}>
                  {agent.scope_summary}
                </p>
                <Link
                  to={`/scopes/${id}/edit`}
                  className="text-xs font-medium inline-flex items-center gap-1 hover:opacity-70 transition-opacity"
                  style={{ color: 'var(--stryda-blue)' }}
                >
                  Edit Scope <ChevronRight size={12} />
                </Link>
              </GovCard>

              {/* Budget */}
              <GovCard>
                <SectionLabel>Budget</SectionLabel>
                <div className="space-y-3">
                  {[
                    // Defensive reads — the /api/governance/registry/{id}
                    // endpoint (AISystemRegistry shape) doesn't populate
                    // agent.budget at all; the old workflow-era agents do.
                    // ?? 0 keeps the card rendering a zero row instead of
                    // crashing on .per_run_cap of undefined.
                    { label: 'Per-call cap', value: formatCost(agent.budget?.per_run_cap ?? 0) },
                    { label: 'Daily', value: formatCost(agent.budget?.current_daily_spend ?? 0), cap: formatCost(agent.budget?.daily_cap ?? 0), pct: (agent.budget?.daily_cap ?? 0) > 0 ? ((agent.budget?.current_daily_spend ?? 0) / (agent.budget?.daily_cap ?? 1)) * 100 : 0 },
                    { label: 'Monthly', value: formatCost(agent.budget?.current_monthly_spend ?? 0), cap: formatCost(agent.budget?.monthly_cap ?? 0), pct: (agent.budget?.monthly_cap ?? 0) > 0 ? ((agent.budget?.current_monthly_spend ?? 0) / (agent.budget?.monthly_cap ?? 1)) * 100 : 0 },
                  ].map((row) => (
                    <div key={row.label}>
                      <div className="flex justify-between mb-1">
                        <span className="text-xs" style={{ color: 'var(--stryda-ink3)' }}>{row.label}</span>
                        <span className="text-xs font-medium" style={{ color: 'var(--stryda-ink)', fontFamily: 'var(--mono)' }}>
                          {row.value}{row.cap ? ` / ${row.cap}` : ''}
                        </span>
                      </div>
                      {row.pct !== undefined && row.cap && (
                        <div className="h-1.5 rounded-full overflow-hidden" style={{ backgroundColor: 'var(--stryda-border)' }}>
                          <div
                            className="h-full rounded-full transition-all"
                            style={{
                              width: `${Math.min(row.pct, 100)}%`,
                              backgroundColor: row.pct >= 90 ? 'var(--stryda-red)' : row.pct >= 70 ? 'var(--stryda-amber)' : 'var(--stryda-green)',
                            }}
                          />
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              </GovCard>
            </div>

            {/* Escalation contacts */}
            <GovCard>
              <SectionLabel>Escalation Contacts</SectionLabel>
              {agent.escalation_contacts.length === 0 ? (
                <p className="text-xs" style={{ color: 'var(--stryda-ink3)' }}>No escalation contacts configured.</p>
              ) : (
                <div className="space-y-2">
                  {agent.escalation_contacts.map((c, i) => (
                    <div
                      key={i}
                      className="flex items-center justify-between py-2 px-3 rounded-lg"
                      style={{ backgroundColor: 'var(--stryda-bg)' }}
                    >
                      <div className="flex items-center gap-2">
                        <Users size={14} style={{ color: 'var(--stryda-ink3)' }} />
                        <span className="text-sm font-medium" style={{ color: 'var(--stryda-ink)' }}>{c.name}</span>
                      </div>
                      <div className="flex items-center gap-3">
                        <span className="text-xs" style={{ color: 'var(--stryda-ink3)' }}>{c.role}</span>
                        <span className="text-xs" style={{ color: 'var(--stryda-ink2)', fontFamily: 'var(--mono)' }}>{c.email}</span>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </GovCard>
          </TabsContent>

          {/* ── TAB: Ledger ── */}
          <TabsContent value="ledger" className="space-y-4 animate-fade-in">
            {/* Deep link to Data Explorer */}
            <Link
              to={`/data-explorer?source=ledger&q=${encodeURIComponent(agent?.name || '')}`}
              className="inline-flex items-center gap-1.5 text-xs hover:underline"
              style={{ color: 'var(--stryda-ink3)' }}
            >
              <Activity size={12} /> View all data for this agent in Data Explorer <ChevronRight size={10} />
            </Link>
            {/* Filter bar */}
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Filter size={13} style={{ color: 'var(--stryda-ink3)' }} />
                <select
                  value={ledgerResultFilter}
                  onChange={(e) => setLedgerResultFilter(e.target.value as LedgerResult | 'all')}
                  className="text-xs px-2 py-1 rounded-md"
                  style={{
                    backgroundColor: 'var(--stryda-surface)',
                    border: '1px solid var(--stryda-border)',
                    color: 'var(--stryda-ink)',
                    fontFamily: 'var(--sans)',
                  }}
                >
                  <option value="all">All Results</option>
                  <option value="authorized">Allowed</option>
                  <option value="denied">Denied</option>
                  <option value="escalated">Escalated</option>
                  <option value="rate_limited">Rate Limited</option>
                  <option value="budget_exceeded">Budget Exceeded</option>
                </select>
                <span className="text-xs" style={{ color: 'var(--stryda-ink3)' }}>
                  {filteredLedger.length} entries
                </span>
              </div>
              <Link
                to="/audit"
                className="text-xs font-medium inline-flex items-center gap-1 hover:opacity-70 transition-opacity"
                style={{ color: 'var(--stryda-blue)' }}
              >
                View in full ledger <ExternalLink size={12} />
              </Link>
            </div>

            {/* Table */}
            <GovCard className="p-0 overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead>
                    <tr style={{ borderBottom: '1px solid var(--stryda-border)' }}>
                      {['Timestamp', 'Action', 'Result', 'Cost', 'Duration'].map((h) => (
                        <th
                          key={h}
                          className="text-left px-4 py-3 font-semibold text-[10px] tracking-wider uppercase"
                          style={{ color: 'var(--stryda-ink3)', fontFamily: 'var(--sans)' }}
                        >
                          {h}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {filteredLedger.length === 0 ? (
                      <tr>
                        <td colSpan={5} className="px-4 py-12 text-center" style={{ color: 'var(--stryda-ink3)' }}>
                          No ledger entries found.
                        </td>
                      </tr>
                    ) : (
                      filteredLedger.map((entry) => {
                        const rb = resultBadgeStyle(entry.result);
                        return (
                          <tr
                            key={entry.id}
                            className="cursor-pointer transition-colors"
                            style={{ borderBottom: '1px solid var(--stryda-border)' }}
                            onClick={() => { setSelectedEntry(entry); setPanelOpen(true); }}
                            onMouseEnter={(e) => { (e.currentTarget as HTMLElement).style.backgroundColor = 'var(--stryda-bg)'; }}
                            onMouseLeave={(e) => { (e.currentTarget as HTMLElement).style.backgroundColor = ''; }}
                          >
                            <td className="px-4 py-3 whitespace-nowrap" style={{ color: 'var(--stryda-ink2)' }}>
                              {formatDatetime(entry.created_at)}
                            </td>
                            <td className="px-4 py-3" style={{ color: 'var(--stryda-ink)' }}>
                              <span className="font-medium">{(() => {
                                const at = entry.action_type || '';
                                const parts = at.split('.');
                                const app = parts[0]?.replace(/_/g, ' ') || at.replace(/_/g, ' ');
                                const action = parts[1]?.replace(/_/g, ' ') || '';
                                return action ? `${app} \u2014 ${action}` : app;
                              })()}</span>
                              {entry.reason && entry.result !== 'authorized' && (
                                <p className="text-[10px] mt-0.5" style={{ color: 'var(--stryda-ink3)' }}>{entry.reason}</p>
                              )}
                            </td>
                            <td className="px-4 py-3">
                              <span
                                className="inline-flex px-2 py-0.5 rounded-full text-[10px] font-semibold capitalize"
                                style={{ backgroundColor: rb.bg, color: rb.text }}
                              >
                                {entry.result === 'authorized' ? 'Allowed' : entry.result === 'denied' ? 'Blocked' : entry.result === 'escalated' ? 'Needs approval' : entry.result.replace(/_/g, ' ')}
                              </span>
                            </td>
                            <td className="px-4 py-3 tabular-nums" style={{ fontFamily: 'var(--mono)', color: 'var(--stryda-ink2)' }}>
                              {formatCost(entry.cost)}
                            </td>
                            <td className="px-4 py-3 tabular-nums" style={{ fontFamily: 'var(--mono)', color: 'var(--stryda-ink3)' }}>
                              {formatDuration(entry.duration_ms)}
                            </td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>
            </GovCard>
          </TabsContent>

          {/* ── TAB: Escalations ── */}
          <TabsContent value="escalations" className="space-y-4 animate-fade-in">
            {/* Status filter & stat */}
            <div className="flex items-center justify-between flex-wrap gap-3">
              <div className="flex items-center gap-1.5">
                {(['all', 'pending', 'approved', 'rejected', 'expired'] as const).map((s) => (
                  <button
                    key={s}
                    onClick={() => setEscalationStatusFilter(s)}
                    className={cn(
                      'px-3 py-1.5 rounded-md text-xs font-medium transition-colors capitalize',
                    )}
                    style={{
                      backgroundColor: escalationStatusFilter === s ? 'var(--stryda-surface)' : 'transparent',
                      color: escalationStatusFilter === s ? 'var(--stryda-ink)' : 'var(--stryda-ink3)',
                      border: escalationStatusFilter === s ? '1px solid var(--stryda-border)' : '1px solid transparent',
                    }}
                  >
                    {s}
                  </button>
                ))}
              </div>
              {avgResolutionTime && (
                <div className="flex items-center gap-1.5 text-xs" style={{ color: 'var(--stryda-ink3)' }}>
                  <Clock size={12} />
                  Avg resolution: <strong style={{ color: 'var(--stryda-ink)', fontFamily: 'var(--mono)' }}>{avgResolutionTime}</strong>
                </div>
              )}
            </div>

            {/* Escalation cards */}
            {filteredEscalations.length === 0 ? (
              <GovCard>
                <p className="text-center text-xs py-8" style={{ color: 'var(--stryda-ink3)' }}>
                  No escalations found.
                </p>
              </GovCard>
            ) : (
              <div className="space-y-3">
                {filteredEscalations.map((esc) => {
                  const es = escalationStatusStyle(esc.status);
                  return (
                    <GovCard key={esc.id}>
                      <div className="flex items-start justify-between gap-3 mb-2">
                        <div>
                          <p className="text-sm font-medium" style={{ color: 'var(--stryda-ink)' }}>
                            {esc.action_type}
                          </p>
                          <p className="text-xs mt-0.5" style={{ color: 'var(--stryda-ink2)' }}>
                            {esc.action_summary}
                          </p>
                        </div>
                        <span
                          className="inline-flex px-2 py-0.5 rounded-full text-[10px] font-semibold capitalize shrink-0"
                          style={{ backgroundColor: es.bg, color: es.text }}
                        >
                          {esc.status}
                        </span>
                      </div>
                      <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs" style={{ color: 'var(--stryda-ink3)' }}>
                        <span>Rule: <strong style={{ color: 'var(--stryda-ink2)' }}>{esc.scope_rule}</strong></span>
                        <span>Cost: <strong style={{ fontFamily: 'var(--mono)', color: 'var(--stryda-ink2)' }}>{formatCost(esc.cost_estimate)}</strong></span>
                        {esc.resolved_by && (
                          <span>Resolved by: <strong style={{ color: 'var(--stryda-ink2)' }}>{esc.resolved_by}</strong></span>
                        )}
                        {esc.resolution_time_ms != null && (
                          <span>Time: <strong style={{ fontFamily: 'var(--mono)', color: 'var(--stryda-ink2)' }}>{formatDuration(esc.resolution_time_ms)}</strong></span>
                        )}
                        <span>{formatDatetime(esc.created_at)}</span>
                      </div>
                    </GovCard>
                  );
                })}
              </div>
            )}
          </TabsContent>

          {/* ── TAB: Identity ── */}
          <TabsContent value="identity" className="space-y-6 animate-fade-in">
            <div
              className="text-center py-2"
            >
              <p
                className="text-lg font-light tracking-wide"
                style={{ fontFamily: 'var(--serif)', color: 'var(--stryda-ink2)' }}
              >
                Permanent Governance Record
              </p>
            </div>

            {/* Identity hash */}
            <GovCard>
              <SectionLabel>Identity Hash</SectionLabel>
              <div className="flex items-start gap-3">
                <Fingerprint size={20} style={{ color: 'var(--stryda-ink3)', marginTop: 2 }} />
                <div className="flex-1">
                  <code
                    className="text-xs break-all leading-relaxed block"
                    style={{ fontFamily: 'var(--mono)', color: 'var(--stryda-ink)' }}
                  >
                    {agent.identity_hash}
                  </code>
                  <div className="mt-2">
                    <CopyHash text={agent.identity_hash} />
                  </div>
                </div>
              </div>
              <div className="mt-4 pt-3" style={{ borderTop: '1px solid var(--stryda-border)' }}>
                <p className="text-xs" style={{ color: 'var(--stryda-ink3)' }}>
                  First seen: <strong style={{ color: 'var(--stryda-ink2)' }}>{formatDate(agent.first_seen_at)}</strong>
                </p>
              </div>
            </GovCard>

            {/* Lifetime stats */}
            <GovCard>
              <SectionLabel>Lifetime Statistics</SectionLabel>
              <div className="grid grid-cols-3 gap-4">
                {[
                  { label: 'Total Actions', value: formatNumber(agent.lifetime_actions), icon: Activity },
                  { label: 'Total Cost', value: formatCost(agent.total_cost), icon: DollarSign },
                  { label: 'Compliance Rate', value: `${agent.lifetime_compliance_rate}%`, icon: Shield },
                ].map((stat) => (
                  <div key={stat.label} className="text-center">
                    <stat.icon size={16} className="mx-auto mb-1.5" style={{ color: 'var(--stryda-ink3)' }} />
                    <p
                      className="text-xl font-semibold tabular-nums"
                      style={{ fontFamily: 'var(--mono)', color: 'var(--stryda-ink)' }}
                    >
                      {stat.value}
                    </p>
                    <p className="text-[10px] uppercase tracking-wider mt-0.5" style={{ color: 'var(--stryda-ink3)' }}>
                      {stat.label}
                    </p>
                  </div>
                ))}
              </div>
            </GovCard>

            {/* Reputation tier */}
            <GovCard>
              <SectionLabel>Reputation Tier</SectionLabel>
              <div className="flex items-center gap-3 mb-3">
                <span
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-sm font-semibold"
                  style={{ backgroundColor: ts.bg, color: ts.text }}
                >
                  <Award size={15} /> {ts.label}
                </span>
                {nextTier(agent.reputation_tier) && (
                  <span className="text-xs" style={{ color: 'var(--stryda-ink3)' }}>
                    Next: {nextTier(agent.reputation_tier)}
                  </span>
                )}
              </div>
              <div className="space-y-2">
                <div className="flex justify-between text-xs" style={{ color: 'var(--stryda-ink3)' }}>
                  <span>Progress</span>
                  <span style={{ fontFamily: 'var(--mono)' }}>{Math.round(tierProgress(agent.reputation_tier))}%</span>
                </div>
                <div className="h-2 rounded-full overflow-hidden" style={{ backgroundColor: 'var(--stryda-border)' }}>
                  <div
                    className="h-full rounded-full transition-all"
                    style={{ width: `${tierProgress(agent.reputation_tier)}%`, backgroundColor: ts.text }}
                  />
                </div>
                <div className="flex justify-between text-[10px]" style={{ color: 'var(--stryda-ink3)' }}>
                  {tierOrder.map((t) => (
                    <span
                      key={t}
                      className="capitalize"
                      style={{
                        fontWeight: t === agent.reputation_tier ? 600 : 400,
                        color: t === agent.reputation_tier ? ts.text : 'var(--stryda-ink3)',
                      }}
                    >
                      {t}
                    </span>
                  ))}
                </div>
              </div>
            </GovCard>

            {/* Compliance history */}
            <GovCard>
              <SectionLabel>Compliance Score History</SectionLabel>
              {agent.compliance_history.length === 0 ? (
                <p className="text-xs" style={{ color: 'var(--stryda-ink3)' }}>No compliance history recorded.</p>
              ) : (
                <div className="space-y-2">
                  {agent.compliance_history.slice(0, 10).map((h, i) => (
                    <div
                      key={i}
                      className="flex items-center justify-between py-2 px-3 rounded-lg"
                      style={{ backgroundColor: 'var(--stryda-bg)' }}
                    >
                      <span className="text-xs" style={{ color: 'var(--stryda-ink3)' }}>
                        {formatDate(h.date)}
                      </span>
                      <span className="text-xs" style={{ color: 'var(--stryda-ink2)' }}>
                        {h.reason}
                      </span>
                      <span
                        className="text-xs font-bold tabular-nums"
                        style={{ fontFamily: 'var(--mono)', color: complianceColor(h.score) }}
                      >
                        {h.score}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </GovCard>

            {/* Request certificate */}
            <div className="flex justify-center">
              <Button
                variant="outline"
                className="gap-2 text-sm"
                style={{
                  borderColor: 'var(--stryda-border)',
                  color: 'var(--stryda-ink)',
                  fontFamily: 'var(--sans)',
                }}
              >
                <Shield size={15} />
                Request Identity Certificate
              </Button>
            </div>
          </TabsContent>
        </Tabs>
      </div>

      {/* Ledger detail slide-out */}
      <LedgerDetailPanel
        entry={selectedEntry}
        isOpen={panelOpen}
        onClose={() => { setPanelOpen(false); setSelectedEntry(null); }}
      />
    </div>
  );
}
