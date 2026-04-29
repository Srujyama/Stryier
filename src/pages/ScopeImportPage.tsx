/**
 * Scope Import — drop a PDF / .txt / .md / .json describing the agent
 * and Stryda proposes scope rules using Claude. Customer reviews
 * per-rule (with rationale visible) and applies what they want.
 *
 * Three states:
 *   1. Upload    — pick a file, send to /api/governance/scopes/propose-from-document
 *   2. Review    — render scopes/rules with per-row checkboxes + rationale
 *   3. Applying  — POST each accepted scope to /api/governance/scopes
 *
 * Anti-foot-gun rules:
 *  - Nothing is created until the customer hits "Apply".
 *  - Each rule shows its rationale so the reviewer can sanity-check before
 *    accepting.
 *  - "Download proposal JSON" is always available so the customer can
 *    archive the LLM output for security review before applying.
 */

import { useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useMutation } from '@tanstack/react-query';
import {
  ArrowLeft,
  Download,
  FileText,
  Loader2,
  Sparkles,
  Upload,
  CheckCircle2,
} from 'lucide-react';
import { authedFetch } from '../lib/authedFetch';
import { toast } from '../hooks/useToast';
import { usePageTitle } from '../hooks/usePageTitle';
import { PageHeader, Panel, MonoChip } from '../components/governance/Primitives';

// ── Types mirroring backend/scope_import.py::proposal_to_dict ───────────

type Permission = 'auto_approve' | 'require_approval' | 'deny';

interface ProposedRuleDTO {
  action_type: string;
  permission: Permission;
  cost_limit: number | null;
  rationale: string;
}

interface ProposedCostCapsDTO {
  per_run: number | null;
  daily: number | null;
  monthly: number | null;
  rationale: string;
}

interface ProposedScopeDTO {
  name: string;
  description: string;
  rationale: string;
  rules: ProposedRuleDTO[];
  cost_caps: ProposedCostCapsDTO;
}

interface ProposalDTO {
  summary: string;
  source_format: string;
  source_chars: number;
  model: string;
  scopes: ProposedScopeDTO[];
}

// Per-scope review state — which scopes/rules are checked, plus
// editable name/description so the reviewer can rename before applying.
interface ScopeReviewState {
  enabled: boolean;
  name: string;
  description: string;
  ruleEnabled: boolean[];
  capsEnabled: boolean;
  isDefault: boolean;
}

// ── Component ───────────────────────────────────────────────────────────

export default function ScopeImportPage() {
  usePageTitle('Import scopes');
  const navigate = useNavigate();
  const [file, setFile] = useState<File | null>(null);
  const [proposal, setProposal] = useState<ProposalDTO | null>(null);
  const [review, setReview] = useState<ScopeReviewState[]>([]);
  const [applying, setApplying] = useState(false);

  // ── Step 1: upload ────────────────────────────────────────────────

  const propose = useMutation({
    mutationFn: async (f: File) => {
      const fd = new FormData();
      fd.append('file', f);
      // authedFetch wraps fetch with auth + JSON; for multipart we use it
      // with body=FormData and DON'T set Content-Type (browser sets the
      // boundary). authedFetch already handles this case — verified in
      // src/lib/authedFetch.ts.
      const r = await authedFetch<{ proposal: ProposalDTO }>(
        '/api/governance/scopes/propose-from-document',
        { method: 'POST', body: fd },
      );
      return r.proposal;
    },
    onSuccess: (p) => {
      setProposal(p);
      // Default review state — every scope and every rule pre-checked,
      // first scope marked is_default. Reviewer flips off what they
      // don't want; opt-out is friendlier than opt-in here because the
      // LLM has already filtered to suggestions worth reviewing.
      setReview(
        p.scopes.map((s, i) => ({
          enabled: true,
          name: s.name,
          description: s.description,
          ruleEnabled: s.rules.map(() => true),
          capsEnabled: !!(
            s.cost_caps.per_run ||
            s.cost_caps.daily ||
            s.cost_caps.monthly
          ),
          isDefault: i === 0,
        })),
      );
    },
    onError: (e: Error) => {
      toast({
        title: 'Couldn’t generate proposal',
        description: e.message,
        variant: 'destructive',
      });
    },
  });

  // ── Step 3: apply ─────────────────────────────────────────────────

  async function applyAccepted() {
    if (!proposal) return;
    setApplying(true);
    let created = 0;
    try {
      for (let i = 0; i < proposal.scopes.length; i++) {
        const ps = proposal.scopes[i];
        const rs = review[i];
        if (!rs.enabled) continue;
        const acceptedRules = ps.rules
          .filter((_, ri) => rs.ruleEnabled[ri])
          .map((r) => ({
            action_type: r.action_type,
            permission: r.permission,
            ...(r.cost_limit != null ? { cost_limit: r.cost_limit } : {}),
          }));
        if (acceptedRules.length === 0) continue;
        const caps = rs.capsEnabled
          ? {
              ...(ps.cost_caps.per_run != null ? { per_run: ps.cost_caps.per_run } : {}),
              ...(ps.cost_caps.daily != null ? { daily: ps.cost_caps.daily } : {}),
              ...(ps.cost_caps.monthly != null ? { monthly: ps.cost_caps.monthly } : {}),
            }
          : {};
        await authedFetch('/api/governance/scopes', {
          method: 'POST',
          body: JSON.stringify({
            name: rs.name.trim() || ps.name,
            description: rs.description,
            is_default: rs.isDefault,
            rules: acceptedRules,
            cost_caps: caps,
          }),
        });
        created++;
      }
      if (created === 0) {
        toast({
          title: 'Nothing to apply',
          description: 'Tick at least one rule before applying.',
          variant: 'destructive',
        });
        return;
      }
      toast({
        title: `${created} scope${created === 1 ? '' : 's'} created`,
        variant: 'success',
      });
      navigate('/scopes');
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      toast({ title: 'Apply failed', description: msg, variant: 'destructive' });
    } finally {
      setApplying(false);
    }
  }

  function downloadProposal() {
    if (!proposal) return;
    const blob = new Blob([JSON.stringify(proposal, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `stryda-scope-proposal-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
  }

  function reset() {
    setFile(null);
    setProposal(null);
    setReview([]);
  }

  const acceptedRuleCount = useMemo(() => {
    if (!proposal) return 0;
    return review.reduce((acc, rs) => {
      if (!rs.enabled) return acc;
      return acc + rs.ruleEnabled.filter(Boolean).length;
    }, 0);
  }, [proposal, review]);

  // ── Render ────────────────────────────────────────────────────────

  return (
    <div className="min-h-screen py-10 px-6 md:px-10">
      <div className="max-w-[1100px] mx-auto">
        <Link
          to="/scopes"
          className="inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground mb-3"
        >
          <ArrowLeft size={12} /> Back to scopes
        </Link>
        <PageHeader
          eyebrow="Import"
          title="Generate scopes from a document"
          subtitle="Upload your agent spec (PDF, .txt, .md, .json). Claude proposes scope rules with rationale. You review per-rule before anything is created."
        />

        {!proposal ? (
          <UploadStep
            file={file}
            setFile={setFile}
            onPropose={() => file && propose.mutate(file)}
            isPending={propose.isPending}
          />
        ) : (
          <ReviewStep
            proposal={proposal}
            review={review}
            setReview={setReview}
            onApply={applyAccepted}
            onDownload={downloadProposal}
            onReset={reset}
            applying={applying}
            acceptedRuleCount={acceptedRuleCount}
          />
        )}
      </div>
    </div>
  );
}

// ── Upload step ─────────────────────────────────────────────────────────

function UploadStep({
  file,
  setFile,
  onPropose,
  isPending,
}: {
  file: File | null;
  setFile: (f: File | null) => void;
  onPropose: () => void;
  isPending: boolean;
}) {
  const [dragOver, setDragOver] = useState(false);

  function onPick(f: File | null | undefined) {
    if (!f) return;
    if (f.size > 5 * 1024 * 1024) {
      toast({
        title: 'File too large',
        description: 'Max 5 MB. Trim the spec or split it.',
        variant: 'destructive',
      });
      return;
    }
    setFile(f);
  }

  return (
    <Panel>
      <div
        onDragOver={(e) => {
          e.preventDefault();
          setDragOver(true);
        }}
        onDragLeave={() => setDragOver(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDragOver(false);
          onPick(e.dataTransfer.files?.[0]);
        }}
        className={`border-2 border-dashed rounded-lg p-8 text-center transition-colors ${
          dragOver ? 'border-primary bg-primary/5' : 'border-border'
        }`}
      >
        {file ? (
          <div className="flex items-center justify-center gap-3">
            <FileText size={20} className="text-muted-foreground" />
            <div className="text-sm">
              <div className="font-medium">{file.name}</div>
              <div className="text-xs text-muted-foreground">
                {(file.size / 1024).toFixed(1)} KB
              </div>
            </div>
            <button
              onClick={() => setFile(null)}
              className="text-xs text-muted-foreground hover:text-foreground underline ml-2"
            >
              change
            </button>
          </div>
        ) : (
          <>
            <Upload size={28} className="mx-auto text-muted-foreground/60" />
            <div className="mt-3 text-sm font-medium">
              Drop your agent spec here
            </div>
            <div className="text-xs text-muted-foreground mt-1">
              PDF, .txt, .md, or .json &middot; max 5&nbsp;MB
            </div>
            <label className="inline-block mt-4 px-4 py-2 text-sm font-medium rounded-md bg-primary text-primary-foreground hover:opacity-90 cursor-pointer">
              Pick a file
              <input
                type="file"
                accept=".pdf,.txt,.md,.json,.yaml,.yml"
                className="hidden"
                onChange={(e) => onPick(e.target.files?.[0] ?? null)}
              />
            </label>
          </>
        )}
      </div>

      <div className="mt-6 flex items-center justify-between">
        <div className="text-xs text-muted-foreground space-y-1">
          <div className="flex items-start gap-1.5">
            <Sparkles size={11} className="mt-0.5" />
            <span>
              Claude reads the spec and proposes scopes with per-rule
              rationale. Stryda pays for the call.
            </span>
          </div>
          <div className="flex items-start gap-1.5">
            <CheckCircle2 size={11} className="mt-0.5" />
            <span>Nothing is created until you review and apply.</span>
          </div>
        </div>
        <button
          disabled={!file || isPending}
          onClick={onPropose}
          className="inline-flex items-center gap-1.5 text-sm font-medium px-4 py-2 rounded-md bg-primary text-primary-foreground hover:opacity-90 disabled:opacity-40"
        >
          {isPending ? (
            <>
              <Loader2 size={14} className="animate-spin" /> Generating&hellip;
            </>
          ) : (
            <>
              <Sparkles size={14} /> Generate proposal
            </>
          )}
        </button>
      </div>
    </Panel>
  );
}

// ── Review step ─────────────────────────────────────────────────────────

function ReviewStep({
  proposal,
  review,
  setReview,
  onApply,
  onDownload,
  onReset,
  applying,
  acceptedRuleCount,
}: {
  proposal: ProposalDTO;
  review: ScopeReviewState[];
  setReview: (r: ScopeReviewState[]) => void;
  onApply: () => void;
  onDownload: () => void;
  onReset: () => void;
  applying: boolean;
  acceptedRuleCount: number;
}) {
  function patchScope(idx: number, patch: Partial<ScopeReviewState>) {
    setReview(review.map((rs, i) => (i === idx ? { ...rs, ...patch } : rs)));
  }
  function patchRule(scopeIdx: number, ruleIdx: number, enabled: boolean) {
    setReview(
      review.map((rs, i) =>
        i === scopeIdx
          ? {
              ...rs,
              ruleEnabled: rs.ruleEnabled.map((v, ri) => (ri === ruleIdx ? enabled : v)),
            }
          : rs,
      ),
    );
  }
  function setSoleDefault(idx: number) {
    setReview(review.map((rs, i) => ({ ...rs, isDefault: i === idx })));
  }

  return (
    <>
      <Panel className="mb-4">
        <div className="flex items-start gap-3">
          <Sparkles size={16} className="text-primary mt-0.5 shrink-0" />
          <div className="flex-1 min-w-0">
            <div className="text-xs font-mono text-muted-foreground mb-1">
              {proposal.model} &middot; {proposal.source_format} &middot;{' '}
              {proposal.source_chars.toLocaleString()} chars
            </div>
            <div className="text-sm">{proposal.summary || 'No summary.'}</div>
          </div>
          <button
            onClick={onDownload}
            className="inline-flex items-center gap-1.5 text-xs px-3 py-1.5 rounded border border-border hover:bg-muted shrink-0"
          >
            <Download size={12} /> JSON
          </button>
        </div>
      </Panel>

      {proposal.scopes.map((ps, scopeIdx) => {
        const rs = review[scopeIdx];
        return (
          <Panel key={scopeIdx} className="mb-4">
            <div className="flex items-start gap-3">
              <input
                type="checkbox"
                checked={rs.enabled}
                onChange={(e) => patchScope(scopeIdx, { enabled: e.target.checked })}
                className="mt-1.5"
                aria-label={`Include scope ${ps.name}`}
              />
              <div className="flex-1 min-w-0">
                <input
                  type="text"
                  value={rs.name}
                  onChange={(e) => patchScope(scopeIdx, { name: e.target.value })}
                  className="w-full text-base font-semibold bg-transparent focus:outline-none focus:ring-2 focus:ring-ring/20 rounded px-1 -ml-1"
                  disabled={!rs.enabled}
                />
                <textarea
                  value={rs.description}
                  onChange={(e) => patchScope(scopeIdx, { description: e.target.value })}
                  rows={2}
                  className="w-full text-xs text-muted-foreground bg-transparent mt-0.5 resize-none focus:outline-none focus:ring-2 focus:ring-ring/20 rounded px-1 -ml-1"
                  disabled={!rs.enabled}
                />
                {ps.rationale && (
                  <div className="text-[11px] italic text-muted-foreground/70 mt-1">
                    Why this scope: {ps.rationale}
                  </div>
                )}
                <label className="inline-flex items-center gap-1.5 text-xs mt-2 cursor-pointer select-none">
                  <input
                    type="radio"
                    name="default-scope"
                    checked={rs.isDefault}
                    onChange={() => setSoleDefault(scopeIdx)}
                    disabled={!rs.enabled}
                  />
                  Make this the default scope (assigned to new clients)
                </label>
              </div>
            </div>

            <div className="mt-4 border-t border-border pt-3">
              <div className="text-[11px] font-medium text-muted-foreground uppercase tracking-wide mb-2">
                Rules ({rs.ruleEnabled.filter(Boolean).length} of {ps.rules.length} accepted)
              </div>
              <div className="space-y-1.5">
                {ps.rules.map((r, ruleIdx) => {
                  const enabled = rs.ruleEnabled[ruleIdx];
                  return (
                    <div
                      key={ruleIdx}
                      className={`flex items-start gap-2 p-2 rounded border ${
                        enabled ? 'border-border' : 'border-border/40 bg-muted/30 opacity-60'
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={enabled}
                        onChange={(e) => patchRule(scopeIdx, ruleIdx, e.target.checked)}
                        className="mt-1"
                        disabled={!rs.enabled}
                      />
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <MonoChip>{r.action_type}</MonoChip>
                          <PermissionBadge permission={r.permission} />
                          {r.cost_limit != null && (
                            <span className="text-[11px] text-muted-foreground">
                              cap ${r.cost_limit.toFixed(2)}
                            </span>
                          )}
                        </div>
                        {r.rationale && (
                          <div className="text-[11px] text-muted-foreground mt-1">
                            {r.rationale}
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            {(ps.cost_caps.per_run || ps.cost_caps.daily || ps.cost_caps.monthly) && (
              <div className="mt-4 border-t border-border pt-3">
                <label className="flex items-start gap-2 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={rs.capsEnabled}
                    onChange={(e) => patchScope(scopeIdx, { capsEnabled: e.target.checked })}
                    className="mt-1"
                    disabled={!rs.enabled}
                  />
                  <div>
                    <div className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground">
                      Cost caps
                    </div>
                    <div className="flex gap-3 text-xs mt-1">
                      <span>per-call: <strong>{fmt(ps.cost_caps.per_run)}</strong></span>
                      <span>daily: <strong>{fmt(ps.cost_caps.daily)}</strong></span>
                      <span>monthly: <strong>{fmt(ps.cost_caps.monthly)}</strong></span>
                    </div>
                    {ps.cost_caps.rationale && (
                      <div className="text-[11px] text-muted-foreground mt-1">
                        {ps.cost_caps.rationale}
                      </div>
                    )}
                  </div>
                </label>
              </div>
            )}
          </Panel>
        );
      })}

      <div className="sticky bottom-4 mt-6">
        <Panel className="flex items-center justify-between gap-3">
          <div className="text-xs text-muted-foreground">
            <strong className="text-foreground">{acceptedRuleCount}</strong>{' '}
            rule{acceptedRuleCount === 1 ? '' : 's'} across{' '}
            <strong className="text-foreground">
              {review.filter((r) => r.enabled).length}
            </strong>{' '}
            scope{review.filter((r) => r.enabled).length === 1 ? '' : 's'} will
            be created.
          </div>
          <div className="flex items-center gap-2">
            <button
              onClick={onReset}
              disabled={applying}
              className="text-sm px-3 py-1.5 rounded border border-border hover:bg-muted disabled:opacity-40"
            >
              Start over
            </button>
            <button
              onClick={onApply}
              disabled={applying || acceptedRuleCount === 0}
              className="inline-flex items-center gap-1.5 text-sm font-medium px-4 py-2 rounded-md bg-primary text-primary-foreground hover:opacity-90 disabled:opacity-40"
            >
              {applying ? (
                <>
                  <Loader2 size={14} className="animate-spin" /> Applying&hellip;
                </>
              ) : (
                <>
                  <CheckCircle2 size={14} /> Apply
                </>
              )}
            </button>
          </div>
        </Panel>
      </div>
    </>
  );
}

// ── Small helpers ───────────────────────────────────────────────────────

function fmt(n: number | null): string {
  if (n == null) return '—';
  return '$' + Number(n).toFixed(2);
}

function PermissionBadge({ permission }: { permission: Permission }) {
  // Live storage vocabulary; see scope_import.py::RULE_PERMISSIONS for
  // why these are the only three values that can land here.
  const styles: Record<Permission, string> = {
    auto_approve:
      'bg-[color:var(--decision-allow)]/10 text-[color:var(--decision-allow)] border-[color:var(--decision-allow)]/30',
    require_approval:
      'bg-[color:var(--decision-escalate)]/10 text-[color:var(--decision-escalate)] border-[color:var(--decision-escalate)]/30',
    deny: 'bg-[color:var(--decision-deny)]/10 text-[color:var(--decision-deny)] border-[color:var(--decision-deny)]/30',
  };
  return (
    <span className={`text-[10px] font-mono px-1.5 py-0.5 rounded border ${styles[permission]}`}>
      {permission}
    </span>
  );
}
