/**
 * MCP clients — register an agent, mint a token, show the config for
 * every supported client.
 *
 * Flow:
 *   1. Click "Generate token" → POST /api/mcp/clients → returns a fresh
 *      bearer once. (Plaintext shown once; we store only the Argon2id hash.)
 *   2. Primary tabs: MCP-native clients (Claude Desktop, Cursor, curl,
 *      Custom). These speak JSON-RPC 2.0 to /api/mcp natively.
 *   3. Webhook fallback expander: Zapier, n8n, Make, Gumloop, ElevenLabs.
 *      These don't speak MCP — they POST to /api/governance/webhook/ingest
 *      which synthesises a stryda.check_action call. MISSION.md:
 *      compatibility path, not the sales motion. Hidden by default so
 *      MCP-native buyers aren't confused into thinking Zapier is a
 *      first-class client.
 *   4. Link to Scopes + Policies so the new agent lands with guardrails.
 */

import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus, RotateCcw, Trash2, CheckCircle2, ArrowUpRight, Info, ChevronDown, ChevronUp } from 'lucide-react';
import { authedFetch } from '../lib/authedFetch';
import { governance, qk } from '../api/governance';
import { toast } from '../hooks/useToast';
import { usePageTitle } from '../hooks/usePageTitle';
import { PageHeader, Panel, MonoChip, CodeBlock, EmptyState } from '../components/governance/Primitives';
import { ClientSetupGuide } from '../components/onboarding/ClientSetupGuide';

interface McpClient {
  id: string;
  name: string;
  kind: string;
  created_at?: string;
  last_used_at?: string | null;
  status?: string;
}

const MCP_PUBLIC_URL =
  (typeof window !== 'undefined' && (window as { __STRYDA_MCP_URL__?: string }).__STRYDA_MCP_URL__) ||
  'https://mcp.stryda.ai/api/mcp';

type ClientKind = 'claude_desktop' | 'cursor' | 'curl' | 'zapier' | 'n8n' | 'make' | 'gumloop' | 'elevenlabs' | 'custom';

// Primary — native MCP clients speaking JSON-RPC 2.0 to /api/mcp.
const MCP_CLIENT_TABS: { kind: ClientKind; label: string; sub: string }[] = [
  { kind: 'claude_desktop', label: 'Claude Desktop', sub: 'claude_desktop_config.json' },
  { kind: 'cursor',         label: 'Cursor',         sub: '.cursor/mcp.json' },
  { kind: 'curl',           label: 'curl',           sub: 'raw JSON-RPC' },
  { kind: 'custom',         label: 'Custom',         sub: 'Any MCP client' },
];

// Webhook fallback — non-MCP orchestrators. These POST to
// /api/governance/webhook/ingest which synthesises a stryda.check_action
// call. Compatibility path per MISSION.md; hidden behind an expander so
// they don't appear equal to the MCP-native clients above.
const WEBHOOK_FALLBACK_TABS: { kind: ClientKind; label: string; sub: string }[] = [
  { kind: 'zapier',     label: 'Zapier',     sub: 'Webhook → Custom Request' },
  { kind: 'n8n',        label: 'n8n',        sub: 'HTTP Request node' },
  { kind: 'make',       label: 'Make',       sub: 'HTTP — Make a Request' },
  { kind: 'gumloop',    label: 'Gumloop',    sub: 'HTTP Request node' },
  { kind: 'elevenlabs', label: 'ElevenLabs', sub: 'Custom tool' },
];

function snippet(kind: ClientKind, token: string): string {
  const url = MCP_PUBLIC_URL;
  switch (kind) {
    case 'claude_desktop':
      // Claude Desktop requires the explicit "type": "http" on remote MCP
      // servers. Without it, current builds (≥0.7) reject the entry with
      // "not a valid MCP server configuration and was skipped." We learned
      // this 2026-04-28 when a user pasted the older shape and got the
      // "skipped: stryda" alert dialog. Cursor accepts both shapes; Claude
      // Desktop is the strict one.
      return JSON.stringify({
        mcpServers: {
          stryda: {
            type: 'http',
            url,
            headers: { Authorization: `Bearer ${token}` },
          },
        },
      }, null, 2);
    case 'cursor':
      return JSON.stringify({
        mcpServers: {
          stryda: {
            url,
            headers: { Authorization: `Bearer ${token}` },
          },
        },
      }, null, 2);
    case 'curl':
      return `curl -sS -X POST ${url} \\
  -H "Authorization: Bearer ${token}" \\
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
  }'`;
    case 'zapier':
      return `URL:    ${url}
Method: POST
Headers:
  Authorization: Bearer ${token}
  Content-Type:  application/json
Body (JSON):
{
  "jsonrpc": "2.0",
  "id": 1,
  "method": "tools/call",
  "params": {
    "name": "stryda.check_action",
    "arguments": {
      "tool": "{{previous_step.tool_name}}",
      "action_type": "{{previous_step.action_type}}",
      "args": {{previous_step.args_json}}
    }
  }
}`;
    case 'n8n':
    case 'make':
    case 'gumloop':
    case 'elevenlabs':
    case 'custom':
      return `POST ${url}
Authorization: Bearer ${token}
Content-Type:  application/json

{
  "jsonrpc": "2.0",
  "id": 1,
  "method": "tools/call",
  "params": {
    "name": "stryda.check_action",
    "arguments": {
      "tool":        "<your-tool-name>",
      "action_type": "<canonical-action-type>",
      "args":        { }
    }
  }
}`;
  }
}

// ── Page ────────────────────────────────────────────────────────────────────

export default function OnboardingPage() {
  usePageTitle('MCP clients');
  const qc = useQueryClient();

  const { data: clients = [], isLoading } = useQuery({
    queryKey: qk.mcpClients,
    queryFn: async () => {
      const r = await authedFetch<{ clients?: McpClient[] }>('/api/mcp/clients');
      return r.clients ?? [];
    },
  });

  // Onboarding requires at least one scope before the user is "fully
  // set up." Without a scope, every check_action lands in secure-by-
  // default deny — the agent appears connected but every action gets
  // refused, which is confusing. The "Next steps" panel below converts
  // step 1 into a real gate using this count.
  const { data: scopesCount = 0 } = useQuery({
    queryKey: ['governance', 'scopes', 'count'],
    queryFn: async () => {
      const r = await authedFetch<{ scopes: { id: string }[] }>('/api/governance/scopes');
      return (r.scopes || []).length;
    },
  });
  const hasScope = scopesCount > 0;

  const [fresh, setFresh] = useState<{ clientId: string; token: string; name: string } | null>(null);
  const [name, setName] = useState('');
  const [activeTab, setActiveTab] = useState<ClientKind>('claude_desktop');

  const create = useMutation({
    mutationFn: async (payload: { name: string; kind: string }) => {
      return authedFetch<{ client: McpClient; token: string }>('/api/mcp/clients', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
    },
    onSuccess: (r) => {
      setFresh({ clientId: r.client.id, token: r.token, name: r.client.name });
      setName('');
      qc.invalidateQueries({ queryKey: qk.mcpClients });
    },
    onError: (e: Error) => toast({ title: 'Could not mint token', description: e.message, variant: 'destructive' }),
  });

  const rotate = useMutation({
    mutationFn: async (id: string) => {
      return authedFetch<{ token: string }>(`/api/mcp/clients/${id}/rotate`, { method: 'POST' });
    },
    onSuccess: (r, id) => {
      const c = clients.find((x) => x.id === id);
      setFresh({ clientId: id, token: r.token, name: c?.name || 'Agent' });
      toast({ title: 'Token rotated', description: 'Update the old config with the new token.', variant: 'success' });
      qc.invalidateQueries({ queryKey: qk.mcpClients });
    },
    onError: (e: Error) => toast({ title: 'Rotate failed', description: e.message, variant: 'destructive' }),
  });

  const revoke = useMutation({
    mutationFn: async (id: string) => authedFetch(`/api/mcp/clients/${id}`, { method: 'DELETE' }),
    onSuccess: () => {
      toast({ title: 'Client revoked', variant: 'success' });
      qc.invalidateQueries({ queryKey: qk.mcpClients });
    },
    onError: (e: Error) => toast({ title: 'Revoke failed', description: e.message, variant: 'destructive' }),
  });

  const handleCreate = () => {
    if (!name.trim()) {
      toast({ title: 'Name required', description: 'Give this agent a name so you can identify it later.', variant: 'warning' });
      return;
    }
    create.mutate({ name: name.trim(), kind: 'claude_desktop' });
  };

  const showingSnippet = useMemo(() => {
    if (!fresh) return '';
    return snippet(activeTab, fresh.token);
  }, [activeTab, fresh]);

  return (
    <div className="min-h-screen py-10 px-6 md:px-10">
      <div className="max-w-[1280px] mx-auto">
        <PageHeader
          eyebrow="MCP clients"
          title={<>Connect an agent <span className="text-muted-foreground/60">in one call</span>.</>}
          subtitle={
            <>
              Every MCP client uses the same contract: <MonoChip>POST {MCP_PUBLIC_URL.replace('https://','')}</MonoChip>,
              {' '}Bearer auth, two tools <MonoChip>stryda.check_action</MonoChip> and <MonoChip>stryda.record_outcome</MonoChip>.
            </>
          }
        />

        {/* ── Mint token ──────────────────────────────────────────────── */}
        {!fresh ? (
          <Panel className="mb-8">
            <div className="flex flex-col md:flex-row items-stretch gap-4">
              <div className="flex-1">
                <label className="page-eyebrow block mb-2">Agent name</label>
                <input
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  onKeyDown={(e) => e.key === 'Enter' && handleCreate()}
                  placeholder="e.g. sales-ops-agent, claude-desktop-main"
                  className="w-full px-3 py-2.5 text-sm bg-muted/50 border border-border rounded-md focus:outline-none focus:ring-2 focus:ring-ring/20"
                  disabled={create.isPending}
                />
              </div>
              <button
                onClick={handleCreate}
                disabled={create.isPending || !name.trim()}
                className="inline-flex items-center justify-center gap-2 px-6 py-2.5 text-sm font-medium rounded-md bg-primary text-primary-foreground hover:opacity-90 disabled:opacity-50 transition-opacity shrink-0 self-end"
              >
                {create.isPending ? 'Minting…' : (
                  <>
                    <Plus size={14} /> Generate token
                  </>
                )}
              </button>
            </div>
            <p className="text-xs text-muted-foreground mt-4 flex items-start gap-2">
              <Info size={12} className="mt-0.5 shrink-0" />
              <span>
                Plaintext token is shown <strong>once</strong>. Stryda stores the Argon2id hash only —
                a dump of the database yields no usable credential. Rotate anytime; old tokens stop working immediately.
              </span>
            </p>
          </Panel>
        ) : (
          <FreshTokenPanel fresh={fresh} onDismiss={() => setFresh(null)} />
        )}

        {/* ── Config snippets ─────────────────────────────────────────── */}
        {fresh && (
          <div id="snippet-pane">
          <Panel
            className="mb-8"
            title="Paste this into your MCP client"
            subtitle={<>Pick the client you're using. The snippet already has your token baked in.</>}
            padded={false}
          >
            <div className="flex border-b border-border overflow-x-auto">
              {MCP_CLIENT_TABS.map((t) => (
                <button
                  key={t.kind}
                  onClick={() => setActiveTab(t.kind)}
                  className={`px-4 py-3 text-xs font-medium whitespace-nowrap border-b-2 transition-colors ${
                    activeTab === t.kind
                      ? 'border-foreground text-foreground'
                      : 'border-transparent text-muted-foreground hover:text-foreground'
                  }`}
                >
                  <div>{t.label}</div>
                  <div className="text-[10px] font-mono mt-0.5 opacity-70">{t.sub}</div>
                </button>
              ))}
            </div>
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 p-5">
              <div className="min-w-0">
                <p className="page-eyebrow mb-2">Snippet</p>
                <CodeBlock code={showingSnippet} lang="bash" />
              </div>
              <div className="min-w-0">
                <ClientSetupGuide kind={activeTab} />
              </div>
            </div>
            <WebhookFallback
              activeTab={activeTab}
              setActiveTab={setActiveTab}
            />
          </Panel>
          </div>
        )}

        {/* ── Setup gate: a client without a scope is not really set up. ── */}
        {clients.length > 0 && !hasScope && (
          <Panel className="mb-4 border-[color:var(--decision-escalate)]/40 bg-[color:var(--decision-escalate)]/5">
            <div className="flex items-start gap-3">
              <Info size={16} className="text-[color:var(--decision-escalate)] mt-0.5 shrink-0" />
              <div className="flex-1">
                <div className="text-sm font-medium">
                  You have an agent registered, but no scope is defined.
                </div>
                <div className="text-xs text-muted-foreground mt-1">
                  Every <span className="font-mono">check_action</span> call will land in secure-by-default <strong>deny</strong> until you create a scope. Two ways:
                </div>
                <div className="flex items-center gap-2 mt-3">
                  <Link
                    to="/scopes/import"
                    className="inline-flex items-center gap-1.5 text-xs font-medium px-3 py-1.5 rounded-md bg-primary text-primary-foreground hover:opacity-90"
                  >
                    Import from a document
                  </Link>
                  <Link
                    to="/scopes/new"
                    className="inline-flex items-center gap-1.5 text-xs font-medium px-3 py-1.5 rounded-md border border-border hover:bg-muted"
                  >
                    Build manually
                  </Link>
                </div>
              </div>
            </div>
          </Panel>
        )}

        {/* ── Next steps ──────────────────────────────────────────────── */}
        {fresh && (
          <Panel className="mb-8" title="Next steps" subtitle="Three things to get this agent live under governance.">
            <ol className="space-y-3 text-sm">
              {/* Step 1 — ?agent=<clientId> binds the new scope to this
                  agent on save. The status pill flips to ✅ once any
                  scope exists; we don't gate on per-agent assignment yet
                  (per-agent scopes are the F-overnight-6 work). */}
              <StepItem
                n={1}
                to={hasScope ? '/scopes' : `/scopes/import`}
                label={hasScope ? 'view' : 'import'}
                done={hasScope}
              >
                <div>
                  {hasScope ? (
                    <>
                      <strong>Scope defined</strong> — {scopesCount} scope{scopesCount === 1 ? '' : 's'} configured. Click <em>view</em> to review or add more.
                    </>
                  ) : (
                    <>
                      Define a <strong>scope</strong> for <span className="font-mono text-xs">{fresh.name}</span> — which action types it's allowed, at what cost caps.
                      <Link
                        to="/scopes/import"
                        className="block text-xs text-primary hover:underline mt-1"
                      >
                        Or upload an agent spec — Stryda proposes scopes from it.
                      </Link>
                    </>
                  )}
                </div>
              </StepItem>
              {/* Step 2 — scrolls back up to the snippet pane. The bearer
                  is only visible on the token-just-minted panel; if the
                  user scrolls away they need a way back. */}
              <StepItem n={2} hash="snippet-pane" label="snippet">
                <div>Paste the snippet above into your agent and run your first <span className="font-mono text-xs">stryda.check_action</span> call.</div>
              </StepItem>
              <StepItem n={3} to="/dashboard" label="dashboard">
                <div>Open the <strong>Dashboard</strong> to watch decisions land as your agent calls tools.</div>
              </StepItem>
            </ol>
          </Panel>
        )}

        {/* ── Registered clients ──────────────────────────────────────── */}
        <Panel
          className="mb-8"
          title="Registered clients"
          subtitle={`${clients.length} agent${clients.length === 1 ? '' : 's'}. Rotate to invalidate the old token; revoke to kill the client entirely.`}
          padded={false}
        >
          {isLoading ? (
            <table className="data-table">
              <tbody>
                <tr><td><div className="skeleton h-4 w-40" /></td><td><div className="skeleton h-4 w-24" /></td><td /></tr>
              </tbody>
            </table>
          ) : clients.length === 0 ? (
            <EmptyState
              title="No clients registered yet"
              body="Generate your first token above. Every agent you govern shows up here."
            />
          ) : (
            <table className="data-table">
              <thead>
                <tr><th>Name</th><th>Kind</th><th>Status</th><th>Last used</th><th /></tr>
              </thead>
              <tbody>
                {clients.map((c) => (
                  <tr key={c.id}>
                    <td className="font-medium text-foreground">{c.name}</td>
                    <td><MonoChip>{c.kind}</MonoChip></td>
                    <td className="text-xs font-mono text-muted-foreground">{c.status || 'connected'}</td>
                    <td className="text-xs font-mono text-muted-foreground">
                      {c.last_used_at ? new Date(c.last_used_at).toLocaleString() : 'never'}
                    </td>
                    <td>
                      <div className="flex items-center justify-end gap-1">
                        <button
                          onClick={() => rotate.mutate(c.id)}
                          disabled={rotate.isPending}
                          className="inline-flex items-center gap-1 px-2 py-1 text-xs rounded hover:bg-muted transition-colors disabled:opacity-40"
                        >
                          <RotateCcw size={11} /> Rotate
                        </button>
                        <button
                          onClick={() => {
                            if (confirm(`Revoke "${c.name}"? Old token stops working immediately.`)) {
                              revoke.mutate(c.id);
                            }
                          }}
                          disabled={revoke.isPending}
                          className="inline-flex items-center gap-1 px-2 py-1 text-xs rounded text-muted-foreground hover:text-[color:var(--decision-deny)] hover:bg-muted transition-colors disabled:opacity-40"
                        >
                          <Trash2 size={11} /> Revoke
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </Panel>

        {/* ── SDK keys (Layer 3 surface — non-MCP buyers) ─────────────────
            Some buyers can't route through MCP — custom Python scripts,
            CrewAI / LangChain agents that aren't MCP-aware. They use
            stryda-sdk against /api/v1/check-action with an
            ``stryda_live_*`` key minted on /developers. Surface a
            pointer here so the onboarding flow doesn't pretend MCP is
            the only path. */}
        <Panel
          title="Need an SDK key too?"
          subtitle="For non-MCP agents — CrewAI, LangChain, OpenAI Agents, raw Python. The SDK calls /api/v1/check-action with an stryda_live_* key."
        >
          <div className="flex items-center justify-between gap-4">
            <p className="text-sm text-muted-foreground">
              Generate a key, set <code className="font-mono text-xs bg-muted px-1 py-0.5 rounded">STRYDA_API_KEY</code> in your environment, and follow the framework quickstart.
            </p>
            <Link
              to="/developers"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border border-border hover:bg-muted transition-colors whitespace-nowrap"
            >
              Open Developers <ArrowUpRight size={12} />
            </Link>
          </div>
        </Panel>
      </div>
    </div>
  );
}

// ── FreshTokenPanel ─────────────────────────────────────────────────────────

function FreshTokenPanel({ fresh, onDismiss }: { fresh: { clientId: string; token: string; name: string }; onDismiss: () => void }) {
  return (
    <Panel
      className="mb-8 border-[color:var(--decision-allow-border)]"
      title={
        <span className="inline-flex items-center gap-2 text-[color:var(--decision-allow)]">
          <CheckCircle2 size={14} /> Token minted for {fresh.name}
        </span>
      }
      subtitle="Copy the token now. For your security Stryda never shows it again."
      actions={
        <button onClick={onDismiss} className="text-xs text-muted-foreground hover:text-foreground">
          mint another
        </button>
      }
    >
      <CodeBlock code={fresh.token} lang="text" label="Bearer token" />
    </Panel>
  );
}

function StepItem({
  n,
  to,
  hash,
  label,
  children,
  done,
}: {
  n: number;
  to?: string;
  hash?: string;
  label?: string;
  children: React.ReactNode;
  // When true, the step number is replaced with a green check and the
  // row visually reads as a passed gate.
  done?: boolean;
}) {
  const action = hash ? (
    <a
      href={`#${hash}`}
      className="text-xs text-muted-foreground hover:text-foreground inline-flex items-center gap-1"
    >
      {label ?? 'jump'} <ArrowUpRight size={12} />
    </a>
  ) : to ? (
    <Link to={to} className="text-xs text-muted-foreground hover:text-foreground inline-flex items-center gap-1">
      {label ?? 'open'} <ArrowUpRight size={12} />
    </Link>
  ) : null;
  return (
    <li className="flex items-start gap-3">
      {done ? (
        <span className="shrink-0 w-6 h-6 rounded-full bg-[color:var(--decision-allow)]/15 text-[color:var(--decision-allow)] flex items-center justify-center">
          <CheckCircle2 size={14} />
        </span>
      ) : (
        <span className="shrink-0 w-6 h-6 rounded-full border border-border flex items-center justify-center text-xs font-mono">{n}</span>
      )}
      <div className="flex-1">{children}</div>
      {action}
    </li>
  );
}

/**
 * Webhook fallback — collapsed by default.
 *
 * Non-MCP orchestrators (Zapier/n8n/Make/Gumloop/ElevenLabs) don't speak
 * JSON-RPC 2.0 natively; they hit /api/governance/webhook/ingest which
 * synthesises a stryda.check_action call. MISSION.md frames this as a
 * compatibility path, not the sales motion — so we hide the tabs behind
 * a disclosure expander rather than rendering them equal to the MCP-
 * native clients. If an expanded webhook tab is already selected we
 * auto-open the section so the user's selection remains visible.
 */
function WebhookFallback({
  activeTab,
  setActiveTab,
}: {
  activeTab: ClientKind;
  setActiveTab: (kind: ClientKind) => void;
}) {
  const fallbackKinds = WEBHOOK_FALLBACK_TABS.map((t) => t.kind) as ClientKind[];
  const activeIsFallback = fallbackKinds.includes(activeTab);
  const [open, setOpen] = useState<boolean>(activeIsFallback);

  return (
    <div className="border-t border-border">
      <button
        onClick={() => setOpen((o) => !o)}
        className="w-full flex items-center justify-between px-5 py-3 text-xs text-muted-foreground hover:text-foreground hover:bg-muted/30 transition-colors"
        aria-expanded={open}
      >
        <span className="flex items-center gap-2">
          Not using MCP? Show webhook fallback for Zapier / n8n / Make / Gumloop / ElevenLabs
        </span>
        {open ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
      </button>
      {open && (
        <>
          <p className="px-5 pb-2 text-[11px] text-muted-foreground/80 leading-relaxed">
            These orchestrators don't speak MCP. They POST to{' '}
            <span className="font-mono">/api/governance/webhook/ingest</span>,
            which synthesises a <span className="font-mono">stryda.check_action</span>{' '}
            call on their behalf. Same pipeline, different transport.
          </p>
          <div className="flex border-t border-border overflow-x-auto">
            {WEBHOOK_FALLBACK_TABS.map((t) => (
              <button
                key={t.kind}
                onClick={() => setActiveTab(t.kind)}
                className={`px-4 py-3 text-xs font-medium whitespace-nowrap border-b-2 transition-colors ${
                  activeTab === t.kind
                    ? 'border-foreground text-foreground'
                    : 'border-transparent text-muted-foreground hover:text-foreground'
                }`}
              >
                <div>{t.label}</div>
                <div className="text-[10px] font-mono mt-0.5 opacity-70">{t.sub}</div>
              </button>
            ))}
          </div>
        </>
      )}
    </div>
  );
}
