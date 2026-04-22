/**
 * Compliance — framework progress.
 *
 * Frameworks supported today: Colorado SB24-205, EU AI Act, NIST AI RMF,
 * ISO 42001, SOC 2, GDPR. Each framework has a set of requirements; each
 * requirement has an auto_status (met / partial / not_met / unknown) and
 * optional manual_override. Evidence export lives per-framework.
 */

import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { RefreshCw, Download, ShieldCheck } from 'lucide-react';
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

export default function CompliancePage() {
  usePageTitle('Compliance');
  const qc = useQueryClient();
  const [selected, setSelected] = useState<string | null>(null);

  const { data: frameworks = [], isLoading } = useQuery({
    queryKey: ['governance', 'compliance', 'frameworks'],
    queryFn: async () => {
      const r = await authedFetch<{ frameworks: Framework[] }>('/api/compliance/frameworks');
      return r.frameworks || [];
    },
  });

  const recheck = useMutation({
    mutationFn: async (id: string) => authedFetch(`/api/compliance/${id}/recheck`, { method: 'POST' }),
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

        {isLoading ? (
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
