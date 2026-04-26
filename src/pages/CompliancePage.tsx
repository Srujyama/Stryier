/**
 * Compliance — framework progress + audit export.
 *
 * Frameworks supported today: Colorado SB24-205, EU AI Act, NIST AI RMF,
 * ISO 42001, SOC 2, GDPR. Each framework has a set of requirements; each
 * requirement has an auto_status (met / partial / not_met / unknown) and
 * optional manual_override. Evidence export lives per-framework.
 *
 * The audit export tab (Compliance tier) assembles a signed tarball
 * containing the ledger window + matching EdDSA JWTs + a JWKS snapshot
 * + a chain-proof document. See backend/compliance_export.py.
 */

import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { RefreshCw, Download, ShieldCheck, FileArchive } from 'lucide-react';
import { authedFetch } from '../lib/authedFetch';
import { toast } from '../hooks/useToast';
import { usePageTitle } from '../hooks/usePageTitle';
import { PageHeader, Panel, DecisionPill, MonoChip, EmptyState } from '../components/governance/Primitives';

interface Framework {
  id: string;
  name: string;
  slug: string;
  description?: string;
  deadline?: string | null;
  requirements_total?: number;
  requirements_met?: number;
  requirements_partial?: number;
  requirements_not_met?: number;
  last_checked_at?: string | null;
}

function pct(n: number, d: number) {
  if (!d) return 0;
  return Math.round((n / d) * 100);
}

type Tab = 'frameworks' | 'export';

export default function CompliancePage() {
  usePageTitle('Compliance');
  const qc = useQueryClient();
  const [selected, setSelected] = useState<string | null>(null);
  const [tab, setTab] = useState<Tab>('frameworks');

  const { data: frameworks = [], isLoading } = useQuery({
    queryKey: ['governance', 'compliance', 'frameworks'],
    queryFn: async () => {
      const r = await authedFetch<{ frameworks: Framework[] }>('/api/governance/compliance');
      return r.frameworks || [];
    },
  });

  const recheck = useMutation({
    mutationFn: async (id: string) => authedFetch(`/api/governance/compliance/${id}/recheck`, { method: 'POST' }),
    onSuccess: () => {
      toast({ title: 'Framework rechecked', variant: 'success' });
      qc.invalidateQueries({ queryKey: ['governance', 'compliance', 'frameworks'] });
    },
    onError: (e: Error) => toast({ title: 'Recheck failed', description: e.message, variant: 'destructive' }),
  });

  return (
    <div className="min-h-screen py-10 px-6 md:px-10">
      <div className="max-w-[1280px] mx-auto">
        <PageHeader
          eyebrow="Observe"
          title="Compliance"
          subtitle="Framework coverage, drawn from the decisions in your ledger. Auto-checks run against requirement signals; manual overrides are recorded."
        />

        <div className="flex gap-1 mb-6 border-b border-border">
          {([
            { id: 'frameworks' as Tab, label: 'Frameworks' },
            { id: 'export' as Tab, label: 'Audit Export' },
          ]).map((t) => (
            <button
              key={t.id}
              onClick={() => setTab(t.id)}
              className={`px-4 py-2 text-sm border-b-2 -mb-px transition-colors ${
                tab === t.id
                  ? 'border-foreground text-foreground'
                  : 'border-transparent text-muted-foreground hover:text-foreground'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        {tab === 'export' ? (
          <AuditExportTab />
        ) : isLoading ? (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {[...Array(4)].map((_, i) => (
              <div key={i} className="panel h-36"><div className="skeleton h-full" /></div>
            ))}
          </div>
        ) : frameworks.length === 0 ? (
          <Panel>
            <EmptyState
              icon={<ShieldCheck size={28} />}
              title="No frameworks configured"
              body="Compliance frameworks are seeded per plan. Contact support to enable Colorado SB24-205, EU AI Act, NIST AI RMF, ISO 42001, SOC 2, or GDPR."
            />
          </Panel>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {frameworks.map((f) => {
              const total = f.requirements_total || 0;
              const met = f.requirements_met || 0;
              const partial = f.requirements_partial || 0;
              const notMet = f.requirements_not_met || 0;
              return (
                <button
                  key={f.id}
                  onClick={() => setSelected(selected === f.id ? null : f.id)}
                  className="panel text-left p-6 hover:border-foreground/30 transition-colors"
                >
                  <div className="flex items-start justify-between gap-4 mb-4">
                    <div>
                      <div className="page-eyebrow mb-1">{f.slug}</div>
                      <h3 className="text-lg font-medium text-foreground" style={{ fontFamily: 'var(--font-serif)' }}>{f.name}</h3>
                      {f.description && <p className="text-xs text-muted-foreground mt-1 line-clamp-2">{f.description}</p>}
                    </div>
                    {f.deadline && (
                      <MonoChip title={`Deadline: ${f.deadline}`}>
                        due {new Date(f.deadline).toLocaleDateString(undefined, { month: 'short', year: '2-digit' })}
                      </MonoChip>
                    )}
                  </div>

                  {total > 0 && (
                    <>
                      <div className="flex h-1.5 rounded-full overflow-hidden mb-3">
                        <div style={{ width: `${pct(met, total)}%`, background: 'var(--decision-allow)' }} />
                        <div style={{ width: `${pct(partial, total)}%`, background: 'var(--decision-escalate)' }} />
                        <div style={{ width: `${pct(notMet, total)}%`, background: 'var(--decision-deny)' }} />
                      </div>
                      <div className="flex items-center gap-4 text-xs">
                        <span className="flex items-center gap-1.5"><DecisionPill decision="allow" className="!text-[9px]" />{met}</span>
                        <span className="flex items-center gap-1.5"><DecisionPill decision="escalate" className="!text-[9px]" />{partial}</span>
                        <span className="flex items-center gap-1.5"><DecisionPill decision="deny" className="!text-[9px]" />{notMet}</span>
                        <span className="text-muted-foreground ml-auto font-mono">{met}/{total}</span>
                      </div>
                    </>
                  )}

                  <div className="flex items-center gap-2 mt-5 pt-4 border-t border-border">
                    <span
                      role="button"
                      onClick={(e) => { e.stopPropagation(); recheck.mutate(f.id); }}
                      className="inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground cursor-pointer"
                    >
                      <RefreshCw size={12} className={recheck.isPending ? 'animate-spin' : ''} /> Recheck
                    </span>
                    <a
                      onClick={(e) => e.stopPropagation()}
                      href={`/api/compliance/${f.id}/export`}
                      className="inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground"
                    >
                      <Download size={12} /> Export evidence
                    </a>
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}


// ── Audit Export tab ───────────────────────────────────────────────────────
//
// Form → POST job → poll job → download tarball. Uses the primitive
// authedFetch for API calls; the download itself is a plain <a href>
// with a token in the query param so browsers handle the binary stream
// natively.

interface ExportJob {
  id: string;
  status: 'queued' | 'running' | 'completed' | 'failed';
  progress: number;
  start_date: string;
  end_date: string;
  framework: string | null;
  row_count: number;
  byte_count: number;
  chain_head_hash: string | null;
  artifact_sha256: string | null;
  error: string | null;
  created_at: string | null;
  completed_at: string | null;
  download_url: string | null;
}

interface ExportFramework {
  id: string;
  name: string;
  version: string;
  controls: string[];
}

function todayIso(offsetDays = 0): string {
  const d = new Date();
  d.setUTCDate(d.getUTCDate() + offsetDays);
  return d.toISOString().slice(0, 10);
}

function humanBytes(n: number): string {
  if (!n) return '—';
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / 1024 / 1024).toFixed(2)} MB`;
}

function AuditExportTab() {
  const qc = useQueryClient();
  const [startDate, setStartDate] = useState(todayIso(-30));
  const [endDate, setEndDate] = useState(todayIso(0));
  const [framework, setFramework] = useState('');
  const [includeRedacted, setIncludeRedacted] = useState(false);
  const [activeJobId, setActiveJobId] = useState<string | null>(null);

  const { data: opts } = useQuery({
    queryKey: ['compliance', 'export-options'],
    queryFn: () => authedFetch<{ frameworks: ExportFramework[] }>('/api/governance/compliance/export-options'),
  });

  const { data: jobsResp } = useQuery({
    queryKey: ['compliance', 'export-jobs'],
    queryFn: () => authedFetch<{ jobs: ExportJob[] }>('/api/governance/compliance/export'),
    refetchInterval: (q) => {
      const jobs = (q.state.data as { jobs: ExportJob[] } | undefined)?.jobs || [];
      const anyPending = jobs.some((j) => j.status === 'queued' || j.status === 'running');
      return anyPending ? 2000 : false;
    },
  });
  const jobs = jobsResp?.jobs ?? [];

  const createJob = useMutation({
    mutationFn: async () => {
      return authedFetch<{ job_id: string; poll_url: string; estimated_seconds: number }>(
        '/api/governance/compliance/export',
        {
          method: 'POST',
          body: JSON.stringify({
            start_date: startDate,
            end_date: endDate,
            agent_ids: [],
            include_redacted: includeRedacted,
            framework,
          }),
        },
      );
    },
    onSuccess: (res) => {
      setActiveJobId(res.job_id);
      toast({ title: 'Export queued', description: `Estimated ${res.estimated_seconds}s.`, variant: 'success' });
      qc.invalidateQueries({ queryKey: ['compliance', 'export-jobs'] });
    },
    onError: (e: Error) => toast({ title: 'Export failed', description: e.message, variant: 'destructive' }),
  });

  useEffect(() => {
    if (!activeJobId) return;
    const job = jobs.find((j) => j.id === activeJobId);
    if (job && (job.status === 'completed' || job.status === 'failed')) {
      if (job.status === 'completed') {
        toast({ title: 'Export ready', description: `${job.row_count} row(s) bundled.`, variant: 'success' });
      } else if (job.error) {
        toast({ title: 'Export failed', description: job.error, variant: 'destructive' });
      }
      setActiveJobId(null);
    }
  }, [jobs, activeJobId]);

  return (
    <div className="space-y-6">
      <Panel>
        <div className="flex items-start gap-3 mb-4">
          <FileArchive size={18} className="mt-0.5" />
          <div>
            <h3 className="text-base font-medium text-foreground">Audit export</h3>
            <p className="text-sm text-muted-foreground mt-1 max-w-prose">
              Assemble a signed, offline-verifiable tarball of your ledger for a date range.
              Each row ships with its EdDSA attestation JWT, the JWKS snapshot that signed it,
              and a chain-proof document an auditor can walk with openssl + any JWT library.
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-4 gap-3 mt-5">
          <label className="text-xs">
            <span className="block text-muted-foreground mb-1">Start date</span>
            <input
              type="date"
              value={startDate}
              onChange={(e) => setStartDate(e.target.value)}
              className="w-full bg-background border border-border rounded px-2 py-1.5 text-sm font-mono"
            />
          </label>
          <label className="text-xs">
            <span className="block text-muted-foreground mb-1">End date</span>
            <input
              type="date"
              value={endDate}
              onChange={(e) => setEndDate(e.target.value)}
              className="w-full bg-background border border-border rounded px-2 py-1.5 text-sm font-mono"
            />
          </label>
          <label className="text-xs">
            <span className="block text-muted-foreground mb-1">Framework map</span>
            <select
              value={framework}
              onChange={(e) => setFramework(e.target.value)}
              className="w-full bg-background border border-border rounded px-2 py-1.5 text-sm"
            >
              <option value="">None</option>
              {(opts?.frameworks ?? []).map((f) => (
                <option key={f.id} value={f.id}>
                  {f.name}
                </option>
              ))}
            </select>
          </label>
          <label className="text-xs flex items-end">
            <span className="inline-flex items-center gap-2 pb-2">
              <input
                type="checkbox"
                checked={includeRedacted}
                onChange={(e) => setIncludeRedacted(e.target.checked)}
              />
              <span>Include redacted action detail</span>
            </span>
          </label>
        </div>

        <div className="mt-5">
          <button
            onClick={() => createJob.mutate()}
            disabled={createJob.isPending || !startDate || !endDate}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-sm border border-border rounded hover:bg-muted disabled:opacity-50"
          >
            <Download size={14} />
            {createJob.isPending ? 'Queuing…' : 'Start export'}
          </button>
        </div>
      </Panel>

      <Panel>
        <div className="flex items-center justify-between mb-3">
          <h3 className="text-base font-medium text-foreground">Recent exports</h3>
          <span className="text-xs text-muted-foreground">
            Artifacts are retained for 30 days.
          </span>
        </div>
        {jobs.length === 0 ? (
          <EmptyState
            icon={<FileArchive size={24} />}
            title="No exports yet"
            body="Start an export above. Your previous jobs will appear here once complete."
          />
        ) : (
          <div className="space-y-2">
            {jobs.map((job) => (
              <div
                key={job.id}
                className="flex items-center gap-4 p-3 border border-border rounded"
              >
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2 text-sm">
                    <MonoChip>{job.start_date} → {job.end_date}</MonoChip>
                    {job.framework && <MonoChip>{job.framework}</MonoChip>}
                    <StatusPill status={job.status} />
                  </div>
                  <div className="text-xs text-muted-foreground mt-1 font-mono truncate">
                    {job.row_count} rows · {humanBytes(job.byte_count)}
                    {job.chain_head_hash && <> · chain {job.chain_head_hash.slice(0, 12)}…</>}
                    {job.artifact_sha256 && <> · sha {job.artifact_sha256.slice(0, 12)}…</>}
                  </div>
                  {job.error && (
                    <div className="text-xs text-destructive mt-1">{job.error}</div>
                  )}
                </div>
                {job.status === 'running' && (
                  <span className="text-xs text-muted-foreground">
                    {Math.round((job.progress || 0) * 100)}%
                  </span>
                )}
                {job.status === 'completed' && job.download_url && (
                  <a
                    href={job.download_url}
                    className="inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground"
                    download
                  >
                    <Download size={12} /> Download
                  </a>
                )}
              </div>
            ))}
          </div>
        )}
      </Panel>
    </div>
  );
}

function StatusPill({ status }: { status: ExportJob['status'] }) {
  const tone =
    status === 'completed' ? 'allow' :
    status === 'failed' ? 'deny' :
    'escalate';
  return (
    <span className="inline-flex items-center gap-1">
      <DecisionPill decision={tone} className="!text-[9px]" />
      <span className="text-xs font-mono text-muted-foreground">{status}</span>
    </span>
  );
}
