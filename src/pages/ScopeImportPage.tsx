/**
 * Scope authoring — generate scopes from a description OR a spec file.
 *
 * Two input modes (tabs):
 *   1. Describe — textarea where the user types what their agent does
 *      → POST /api/governance/scopes/propose-from-description
 *   2. Upload   — pick a PDF / .txt / .md / .json
 *      → POST /api/governance/scopes/propose-from-document
 *
 * Both paths run the same two-stage pipeline server-side (catalog
 * extraction → scope generation with coverage check) and return the
 * same ProposalDTO shape. The UI doesn't care which mode produced the
 * proposal once it lands in review.
 *
 * Three flow states:
 *   1. Input    — user picks Describe or Upload
 *   2. Review   — render scopes/rules with per-row checkboxes + rationale,
 *                 the inferred tool catalog, and any uncovered tools
 *   3. Applying — POST each accepted scope to /api/governance/scopes
 *
 * Anti-foot-gun rules:
 *  - Nothing is created until the customer hits "Apply".
 *  - Each rule shows its rationale so the reviewer can sanity-check.
 *  - "Download proposal JSON" is always available so the customer can
 *    archive the LLM output for security review before applying.
 *  - Uncovered-tool warnings surface tool names that no rule pattern
 *    catches — visual signal that the rules will silently deny those
 *    calls if applied as-is.
 */

import { useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useMutation } from '@tanstack/react-query';
import {
  AlertTriangle,
  ArrowLeft,
  Download,
  FileText,
  Loader2,
  Pencil,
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

// Stage-1 output: enumeration of tools the agent will plausibly call,
// with synonym lists. Surfaced to the reviewer so they can sanity-check
// "did Stryda guess my agent's tool surface correctly?" BEFORE looking
// at the rules.
interface CatalogToolDTO {
  name: string;
  intent: string;
  canonical_action_type: string;
  synonyms: string[];
  side_effect: 'read' | 'write' | 'money' | 'external_send' | 'delete';
  estimated_cost_usd: number | null;
  notes: string;
}

interface CatalogDTO {
  agent_summary: string;
  tools: CatalogToolDTO[];
}

interface ProposalDTO {
  summary: string;
  source_format: string;
  source_chars: number;
  model: string;
  scopes: ProposedScopeDTO[];
  // New for the two-stage pipeline (2026-04-29):
  catalog: CatalogDTO | null;
  uncovered_tools: string[];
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

// Mirrors backend MAX_DESCRIPTION_CHARS in scope_import.py. Kept in sync
// manually because the SPA can't import Python — if the backend cap moves,
// move this too. Render the counter in red when the user crosses 90% so
// they have warning before the textarea hard-locks.
const MAX_DESCRIPTION_CHARS = 8_000;

type InputMode = 'describe' | 'upload';

export default function ScopeImportPage() {
  usePageTitle('Generate scope');
  const navigate = useNavigate();

  const [mode, setMode] = useState<InputMode>('describe');
  const [description, setDescription] = useState('');
  const [file, setFile] = useState<File | null>(null);

  const [proposal, setProposal] = useState<ProposalDTO | null>(null);
  const [review, setReview] = useState<ScopeReviewState[]>([]);
  const [applying, setApplying] = useState(false);

  // ── Step 1a: upload path ──────────────────────────────────────────

  const proposeFromUpload = useMutation({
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
      setReview(buildInitialReviewState(p));
    },
    onError: (e: Error) => {
      toast({
        title: 'Couldn’t generate proposal',
        description: e.message,
        variant: 'destructive',
      });
    },
  });

  // ── Step 1b: describe path ────────────────────────────────────────

  const proposeFromDescription = useMutation({
    mutationFn: async (desc: string) => {
      const r = await authedFetch<{ proposal: ProposalDTO }>(
        '/api/governance/scopes/propose-from-description',
        {
          method: 'POST',
          body: JSON.stringify({ description: desc }),
        },
      );
      return r.proposal;
    },
    onSuccess: (p) => {
      setProposal(p);
      setReview(buildInitialReviewState(p));
    },
    onError: (e: Error) => {
      toast({
        title: 'Couldn’t generate proposal',
        description: e.message,
        variant: 'destructive',
      });
    },
  });

  const isPending = proposeFromUpload.isPending || proposeFromDescription.isPending;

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
    setDescription('');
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
          eyebrow="Generate"
          title="Generate a scope from your agent"
          subtitle="Tell Stryda what your agent does — by typing it out or uploading a spec — and Claude proposes scope rules that cover every action it can take. You review per-rule before anything is created."
        />

        {!proposal ? (
          <InputStep
            mode={mode}
            setMode={setMode}
            description={description}
            setDescription={setDescription}
            file={file}
            setFile={setFile}
            isPending={isPending}
            onProposeFromDescription={() =>
              description.trim() && proposeFromDescription.mutate(description.trim())
            }
            onProposeFromUpload={() => file && proposeFromUpload.mutate(file)}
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

// ── Helpers ─────────────────────────────────────────────────────────────

// Default per-scope review state — every scope and every rule pre-checked,
// first scope marked as default. Reviewer flips off what they don't want;
// opt-out is friendlier than opt-in here because the LLM has already
// filtered to suggestions worth reviewing.
function buildInitialReviewState(p: ProposalDTO): ScopeReviewState[] {
  return p.scopes.map((s, i) => ({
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
  }));
}

// ── Input step (Describe / Upload tabs) ─────────────────────────────────

function InputStep({
  mode,
  setMode,
  description,
  setDescription,
  file,
  setFile,
  isPending,
  onProposeFromDescription,
  onProposeFromUpload,
}: {
  mode: InputMode;
  setMode: (m: InputMode) => void;
  description: string;
  setDescription: (s: string) => void;
  file: File | null;
  setFile: (f: File | null) => void;
  isPending: boolean;
  onProposeFromDescription: () => void;
  onProposeFromUpload: () => void;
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

  // Live counter; flip warning color past 90% so the user sees a soft
  // ceiling before the hard 8K cap kicks in.
  const charCount = description.length;
  const charPctUsed = charCount / MAX_DESCRIPTION_CHARS;

  const canSubmit =
    mode === 'describe'
      ? description.trim().length > 0 && charCount <= MAX_DESCRIPTION_CHARS
      : !!file;

  return (
    <Panel padded={false}>
      {/* Tabs */}
      <div className="flex border-b border-border">
        <button
          onClick={() => setMode('describe')}
          className={`flex items-center gap-1.5 px-5 py-3 text-sm font-medium border-b-2 transition-colors ${
            mode === 'describe'
              ? 'border-foreground text-foreground'
              : 'border-transparent text-muted-foreground hover:text-foreground'
          }`}
        >
          <Pencil size={14} /> Describe
        </button>
        <button
          onClick={() => setMode('upload')}
          className={`flex items-center gap-1.5 px-5 py-3 text-sm font-medium border-b-2 transition-colors ${
            mode === 'upload'
              ? 'border-foreground text-foreground'
              : 'border-transparent text-muted-foreground hover:text-foreground'
          }`}
        >
          <Upload size={14} /> Upload spec
        </button>
      </div>

      <div className="p-5">
        {mode === 'describe' ? (
          <>
            <label className="block">
              <div className="text-xs font-medium text-muted-foreground uppercase tracking-wide mb-2">
                What does your agent do?
              </div>
              <textarea
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                rows={10}
                maxLength={MAX_DESCRIPTION_CHARS}
                placeholder="e.g. Customer-support bot that processes Stripe refunds up to $500, looks up Salesforce records for context, and sends Gmail follow-ups. Refunds always require human approval; reads can auto-approve."
                className="w-full bg-muted/30 border border-border rounded-md p-3 text-sm font-mono leading-relaxed focus:outline-none focus:ring-2 focus:ring-ring/20 resize-y"
              />
            </label>
            <div className="flex items-center justify-between mt-2 text-xs">
              <div className="text-muted-foreground space-y-0.5">
                <div>
                  Be specific about: what tools the agent calls, any
                  spending limits, what should require human approval.
                </div>
                <div className="opacity-70">
                  Stryda extracts the agent's tool catalog from your
                  description before writing rules — covers synonyms
                  too (e.g. <code className="font-mono">stripe.refund</code> vs <code className="font-mono">payments.refund</code>).
                </div>
              </div>
              <span
                className={`font-mono shrink-0 ml-3 ${
                  charPctUsed > 0.9 ? 'text-[color:var(--decision-deny)]' : 'text-muted-foreground'
                }`}
              >
                {charCount.toLocaleString()} / {MAX_DESCRIPTION_CHARS.toLocaleString()}
              </span>
            </div>
          </>
        ) : (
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
        )}

        <div className="mt-6 flex items-center justify-between">
          <div className="text-xs text-muted-foreground space-y-1">
            <div className="flex items-start gap-1.5">
              <Sparkles size={11} className="mt-0.5" />
              <span>
                Stryda enumerates the tool catalog, then writes rules that
                cover every tool — including synonym variants.
              </span>
            </div>
            <div className="flex items-start gap-1.5">
              <CheckCircle2 size={11} className="mt-0.5" />
              <span>Nothing is created until you review and apply.</span>
            </div>
          </div>
          <button
            disabled={!canSubmit || isPending}
            onClick={
              mode === 'describe' ? onProposeFromDescription : onProposeFromUpload
            }
            className="inline-flex items-center gap-1.5 text-sm font-medium px-4 py-2 rounded-md bg-primary text-primary-foreground hover:opacity-90 disabled:opacity-40"
          >
            {isPending ? (
              <>
                <Loader2 size={14} className="animate-spin" /> Generating&hellip;
              </>
            ) : (
              <>
                <Sparkles size={14} /> Generate scope
              </>
            )}
          </button>
        </div>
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

      {/* Tool catalog Stryda inferred from the description / spec.
          Surfaced BEFORE the rules so the reviewer can sanity-check
          "did Stryda guess my tools right?" before tweaking permissions. */}
      {proposal.catalog && proposal.catalog.tools.length > 0 && (
        <Panel className="mb-4">
          <div className="text-[11px] font-medium text-muted-foreground uppercase tracking-wide mb-2">
            Tools Stryda thinks your agent has ({proposal.catalog.tools.length})
          </div>
          <div className="space-y-1.5">
            {proposal.catalog.tools.map((t, i) => (
              <div key={i} className="flex items-start gap-2 text-xs">
                <SideEffectBadge se={t.side_effect} />
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="font-medium">{t.intent}</span>
                    <MonoChip>{t.canonical_action_type}</MonoChip>
                    {t.synonyms.length > 0 && (
                      <span className="text-[10px] text-muted-foreground">
                        also: {t.synonyms.slice(0, 4).map((s) => (
                          <code key={s} className="font-mono mx-1">{s}</code>
                        ))}
                      </span>
                    )}
                  </div>
                  {t.notes && (
                    <div className="text-[11px] text-muted-foreground/80 mt-0.5">
                      {t.notes}
                    </div>
                  )}
                </div>
              </div>
            ))}
          </div>
        </Panel>
      )}

      {/* Uncovered-tools warning. Empty list → don't render. Non-empty
          → user must see this before they apply, because every entry
          is an action_type that will silently land in deny if applied. */}
      {proposal.uncovered_tools.length > 0 && (
        <Panel className="mb-4 border-[color:var(--decision-deny)]/40 bg-[color:var(--decision-deny)]/5">
          <div className="flex items-start gap-3">
            <AlertTriangle
              size={16}
              className="text-[color:var(--decision-deny)] mt-0.5 shrink-0"
            />
            <div className="flex-1 min-w-0">
              <div className="text-sm font-medium">
                {proposal.uncovered_tools.length} tool{proposal.uncovered_tools.length === 1 ? '' : 's'} no rule covers
              </div>
              <div className="text-xs text-muted-foreground mt-1">
                Stryda thinks your agent might emit these action_type strings,
                but no generated rule pattern matches them. If applied as-is,
                calls with these names will land in <strong>deny</strong>.
                Add a rule manually, or regenerate.
              </div>
              <div className="flex flex-wrap gap-1.5 mt-2">
                {proposal.uncovered_tools.map((t) => (
                  <MonoChip key={t}>{t}</MonoChip>
                ))}
              </div>
            </div>
          </div>
        </Panel>
      )}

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

// Catalog tools come tagged with one of these side-effect classes
// (read | write | money | external_send | delete). Side-effect drives
// the LLM's permission default and the badge color so the reviewer can
// scan the catalog at a glance.
type SideEffect = CatalogToolDTO['side_effect'];

function SideEffectBadge({ se }: { se: SideEffect }) {
  const styles: Record<SideEffect, string> = {
    read: 'bg-[color:var(--decision-allow)]/10 text-[color:var(--decision-allow)]',
    write: 'bg-[color:var(--decision-escalate)]/10 text-[color:var(--decision-escalate)]',
    money: 'bg-[color:var(--decision-deny)]/10 text-[color:var(--decision-deny)]',
    external_send: 'bg-[color:var(--decision-escalate)]/10 text-[color:var(--decision-escalate)]',
    delete: 'bg-[color:var(--decision-deny)]/10 text-[color:var(--decision-deny)]',
  };
  return (
    <span
      className={`text-[10px] font-mono uppercase tracking-wide px-1.5 py-0.5 rounded shrink-0 mt-0.5 ${styles[se]}`}
    >
      {se.replace('_', ' ')}
    </span>
  );
}
