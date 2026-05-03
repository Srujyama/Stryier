/**
 * Canonical API wrappers for the governance surface.
 *
 * Every page should hit the backend through one of these — not via ad-hoc
 * `authedFetch<...>()` literals. Consolidating the URL + response shape
 * in one module means we can rename an endpoint (or add a retry / cache
 * invalidation rule) in exactly one place.
 *
 * Pair with `@tanstack/react-query` in pages:
 *
 *   const { data, isLoading } = useQuery({
 *     queryKey: ['escalations'],
 *     queryFn: governance.listEscalations,
 *   });
 */

import { authedFetch } from '../lib/authedFetch';

// ── Shared types ────────────────────────────────────────────────────────────

export interface Escalation {
  id: string;
  agent_name?: string;
  ledger_entry_id?: string;
  action_type?: string;
  reason?: string;
  status?: 'pending' | 'approved' | 'rejected' | 'expired' | 'partially_approved';
  decided_by?: string | null;
  decided_at?: string | null;
  created_at: string;
  expires_at?: string | null;
  action_detail?: Record<string, unknown>;
  required_approvals?: number;
  current_approvals?: number;
  // 2026-04-30 — Optional advisory note from the LLM advisor (Option A).
  // ``null`` when the advisor was disabled / rate-limited / failed.
  // Render as a clearly-labelled card distinct from the deterministic
  // reason field; the LLM's note is a hint, not the binding decision.
  llm_advisor?: {
    text: string;
    risk: 'low' | 'medium' | 'high';
    model: string;
    kind: 'reviewer_note';
  } | null;
}

export interface EscalationDecideResponse {
  escalation?: { status?: string };
  replay?: {
    ok?: boolean;
    status?: string;
    tool?: string;
    reason?: string;
    replayed?: boolean;
  };
}

export interface DashboardSummary {
  governance_score?: number | null;
  active_policies?: number;
  active_scopes?: number;
  pending_approvals?: number;
  pending_escalations?: number;
  // Count of registered MCP clients + AI systems. Used by the sidebar to
  // gate the Upgrade-plan CTA on empty accounts — a brand-new user with
  // zero registered clients shouldn't see a paywall push before they've
  // done anything.
  total_ai_systems?: number;
  agents_registered?: number;
  // Sidebar "0" badge counts — honest zero-counts on fresh accounts.
  ledger_count?: number;
  risk_assessed?: number;
  budget_summary?: {
    spend_mtd?: number;
    budget_mtd?: number;
    pct_consumed?: number;
  };
  risk_distribution?: Record<string, number>;
  recent_violations?: unknown[];
}

// PLAN #1.6: matched-rule evidence captured at decision time. Shape mirrors
// backend/governance_engine.py::_serialize_policy_evidence. `null` for rows
// written before the 0006 migration (those rows verify under
// payload_version=1 which doesn't include evidence in the chain hash).
export interface PolicyEvidence {
  schema_version: number;
  matched: boolean;
  matched_by: string;       // "scope_rule" | "hard_rule" | "policy_engine" | "cost_cap" | etc.
  rule_id: string;
  rule_name: string;
  expression: string;
  decision: string;          // "authorized" | "escalated" | "denied"
  decision_reason: string;
  inspected_inputs: Record<string, unknown>;
  scope_id: string | null;
  scope_name: string;
}

export interface LedgerEntry {
  id: string;
  user_id: string;
  agent_id?: string;
  agent_name?: string;
  run_id?: string;
  action_type: string;
  action_detail?: Record<string, unknown>;
  authorization_result: string;
  authorization_reason?: string;
  reason?: string;
  scope_id?: string | null;
  policy_id?: string | null;
  cost_usd?: number;
  tokens_used?: number;
  model_used?: string;
  duration_ms?: number;
  // mcp | sdk | api | manual — which Stryda enforcement surface produced this row.
  source_platform?: string;
  human_reviewer?: string;
  ip_address?: string;
  created_at: string;
  integrity_hash?: string;
  previous_hash?: string;
  // PLAN #1.6: optional — present on rows written at payload_version >= 2.
  policy_evidence?: PolicyEvidence | null;
  payload_version?: number;
}

export interface LedgerStats {
  period_days: number;
  total_actions: number;
  by_result: { authorized?: number; escalated?: number; denied?: number };
  total_cost_usd: number;
  total_tokens: number;
  avg_duration_ms: number;
  by_platform: Record<string, number>;
}

export interface AiRegistryEntry {
  id: string;
  name: string;
  system_type: string;
  risk_level: string;
  has_guardrails: boolean;
  has_approval_gates: boolean;
  is_customer_facing: boolean;
  created_at: string;
}

// ── Escalations ─────────────────────────────────────────────────────────────

export const governance = {
  listEscalations: async (): Promise<Escalation[]> => {
    const r = await authedFetch<{ escalations?: Escalation[] }>(
      '/api/governance/escalations',
    );
    return r.escalations ?? [];
  },

  decideEscalation: (
    id: string,
    action: 'approve' | 'reject',
    notes?: string,
  ): Promise<EscalationDecideResponse> => {
    const endpoint = action === 'approve' ? 'approve' : 'reject';
    return authedFetch<EscalationDecideResponse>(
      `/api/governance/escalations/${id}/${endpoint}`,
      {
        method: 'POST',
        body: JSON.stringify({ notes: notes ?? '' }),
      },
    );
  },

  // ── Dashboard ─────────────────────────────────────────────────────────────
  dashboardSummary: (): Promise<DashboardSummary> =>
    authedFetch<DashboardSummary>('/api/governance/dashboard'),

  // ── Ledger / audit ────────────────────────────────────────────────────────
  // Backend: GET /api/governance/ledger?limit=N&action_type=... → {entries, total, limit, offset}.
  // The richer endpoint returns agent_name, source_platform, model_used,
  // duration_ms, tokens_used, scope_id, policy_id, action_detail — all of
  // which the SPA renders. The /live variant strips most of those out.
  listLedgerEntries: async (params: {
    limit?: number;
    action_type?: string;
  } = {}): Promise<{ entries: LedgerEntry[]; total: number }> => {
    const qs = new URLSearchParams();
    if (params.limit != null) qs.set('limit', String(params.limit));
    if (params.action_type) qs.set('action_type', params.action_type);
    const suffix = qs.toString() ? `?${qs}` : '';
    const r = await authedFetch<{ entries: LedgerEntry[]; total?: number }>(
      `/api/governance/ledger${suffix}`,
    );
    const entries = r.entries ?? [];
    return { entries, total: r.total ?? entries.length };
  },

  ledgerStats: (days = 30): Promise<LedgerStats> =>
    authedFetch<LedgerStats>(`/api/governance/ledger/stats?days=${days}`),

  // Backend: GET /api/ledger/verify (chain verify for current user).
  verifyLedger: (): Promise<{
    ok: boolean;
    checked: number;
    broken: number;
    detail?: string;
  }> => authedFetch('/api/ledger/verify'),

  // ── AI Registry ───────────────────────────────────────────────────────────
  listRegistryEntries: async (): Promise<AiRegistryEntry[]> => {
    const r = await authedFetch<{ systems?: AiRegistryEntry[] }>(
      '/api/governance/registry',
    );
    return r.systems ?? [];
  },

  registerSystem: (body: Partial<AiRegistryEntry>): Promise<AiRegistryEntry> =>
    authedFetch<AiRegistryEntry>('/api/governance/registry', {
      method: 'POST',
      body: JSON.stringify(body),
    }),

  // ── MCP clients ───────────────────────────────────────────────────────────
  listMcpClients: async (): Promise<{ id: string; name: string; kind: string }[]> => {
    const r = await authedFetch<{ clients?: { id: string; name: string; kind: string }[] }>(
      '/api/mcp/clients',
    );
    return r.clients ?? [];
  },

  // ── Audit queue (admin) ───────────────────────────────────────────────────
  auditQueueStatus: (): Promise<{ depth: number; bytes: number; path: string }> =>
    authedFetch('/api/admin/audit-queue'),

  drainAuditQueue: (): Promise<{ drained: number }> =>
    authedFetch('/api/admin/audit-queue/drain', { method: 'POST' }),
};

// Query keys — centralized so invalidation after a mutation hits the right
// caches without us having to grep for literal arrays across the codebase.
export const qk = {
  escalations: ['governance', 'escalations'] as const,
  dashboardSummary: ['governance', 'dashboard'] as const,
  ledger: (params: object = {}) =>
    ['governance', 'ledger', params] as const,
  ledgerStats: (days: number) => ['governance', 'ledger', 'stats', days] as const,
  registry: ['governance', 'registry'] as const,
  mcpClients: ['mcp', 'clients'] as const,
  auditQueue: ['admin', 'audit-queue'] as const,
};
