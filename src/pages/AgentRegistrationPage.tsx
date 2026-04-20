import { useState, useEffect, useCallback, useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  ArrowLeft,
  ArrowRight,
  Bot,
  Cpu,
  Wand2,
  Mic2,
  Blocks,
  Copy,
  Check,
  AlertTriangle,
  Shield,
  DollarSign,
  Bell,
  Mail,
  Clock,
  ChevronDown,
  Loader2,
  KeyRound,
  ExternalLink,
} from 'lucide-react';
import { authedFetch as apiFetch } from '../lib/authedFetch';
import { toast } from '../hooks/useToast';
import { usePageTitle } from '../hooks/usePageTitle';
import { Card, CardContent } from '../components/ui/card';
import { Button } from '../components/ui/button';
import { Badge } from '../components/ui/badge';
import { Input } from '../components/ui/input';
import { Textarea } from '../components/ui/textarea';
import { cn } from '../lib/utils';

/* ════════════════════════════════════════════════════════════════
   Types
   ════════════════════════════════════════════════════════════════ */

interface Scope {
  id: string;
  name: string;
  description?: string;
  rules?: Array<{ id: string; permission: string; level: string }>;
}

// Custom Webhook removed 2026-04-20: platform is AI-agent-only. Every source
// below is a host for an AI agent, and we provision an MCP token it uses to
// call Stryda's governed tools.
type SourceType = 'zapier' | 'n8n' | 'make' | 'gumloop' | 'elevenlabs';

interface FormData {
  name: string;
  description: string;
  source: SourceType | null;
  scopeId: string | null;
  perRunCap: number;
  dailyCap: number;
  monthlyCap: number;
  alertAt80: boolean;
  escalationEmail: string;
  escalationTimeout: string;
  timeoutAction: string;
}

interface McpCredentials {
  clientId: string;
  bearerToken: string;
  serverUrl: string;
}

type UpdateFn = <K extends keyof FormData>(key: K, val: FormData[K]) => void;

/* ════════════════════════════════════════════════════════════════
   Source options
   ════════════════════════════════════════════════════════════════ */

const SOURCE_OPTIONS: {
  id: SourceType;
  label: string;
  icon: React.ElementType;
  color: string;
  // MCP kind sent to POST /api/mcp/clients — backend accepts claude_desktop,
  // cursor, custom, other. Everything not-native maps to 'custom'.
  mcpKind: 'claude_desktop' | 'cursor' | 'custom' | 'other';
}[] = [
  { id: 'zapier', label: 'Zapier', icon: Blocks, color: 'text-orange-500', mcpKind: 'custom' },
  { id: 'n8n', label: 'n8n', icon: Cpu, color: 'text-red-400', mcpKind: 'custom' },
  { id: 'make', label: 'Make', icon: Wand2, color: 'text-violet-400', mcpKind: 'custom' },
  { id: 'gumloop', label: 'Gumloop', icon: Bot, color: 'text-emerald-400', mcpKind: 'custom' },
  { id: 'elevenlabs', label: 'ElevenLabs', icon: Mic2, color: 'text-blue-400', mcpKind: 'custom' },
];

const TIMEOUT_OPTIONS = [
  { value: '1h', label: '1 hour' },
  { value: '4h', label: '4 hours' },
  { value: '8h', label: '8 hours' },
  { value: '24h', label: '24 hours' },
  { value: '48h', label: '48 hours' },
];

const TIMEOUT_ACTIONS = [
  { value: 'auto-reject', label: 'Auto-reject' },
  { value: 'auto-approve', label: 'Auto-approve' },
  { value: 're-escalate', label: 'Re-escalate' },
];

const STEP_LABELS = ['Identity', 'Scope', 'Budget', 'Escalation', 'Review'];

/* ════════════════════════════════════════════════════════════════
   Step components (module scope — critical: defining these inside
   the parent component re-mounts them on every keystroke, which is
   why typing into the old Agent Name input only registered one char
   at a time before focus was lost.)
   ════════════════════════════════════════════════════════════════ */

interface StepProps {
  form: FormData;
  update: UpdateFn;
}

function StepIdentity({ form, update }: StepProps) {
  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-xl font-semibold text-foreground mb-1">Agent Identity</h2>
        <p className="text-sm text-muted-foreground">Name your agent and choose where it runs.</p>
      </div>

      <div className="space-y-4">
        <div>
          <label className="text-sm font-medium text-foreground mb-1.5 block">
            Agent Name <span className="text-destructive">*</span>
          </label>
          <Input
            value={form.name}
            onChange={(e) => update('name', e.target.value.slice(0, 60))}
            placeholder="e.g. Lead Qualifier Bot"
            maxLength={60}
          />
          <p className="text-xs text-muted-foreground mt-1">{form.name.length}/60 characters</p>
        </div>

        <div>
          <label className="text-sm font-medium text-foreground mb-1.5 block">Description</label>
          <Textarea
            value={form.description}
            onChange={(e) => update('description', e.target.value)}
            placeholder="What does this agent do? (optional)"
            rows={3}
          />
        </div>

        <div>
          <label className="text-sm font-medium text-foreground mb-3 block">
            Host Platform <span className="text-destructive">*</span>
          </label>
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
            {SOURCE_OPTIONS.map((src) => {
              const Icon = src.icon;
              const selected = form.source === src.id;
              return (
                <button
                  key={src.id}
                  onClick={() => update('source', src.id)}
                  className={cn(
                    'flex flex-col items-center justify-center gap-2 p-4 rounded-xl border-2 transition-all text-center',
                    selected
                      ? 'border-violet-500 bg-violet-500/10'
                      : 'border-border bg-card hover:border-violet-500/40',
                  )}
                >
                  <Icon className={cn('w-7 h-7', selected ? 'text-violet-400' : src.color)} />
                  <span className={cn('text-sm font-medium', selected ? 'text-foreground' : 'text-muted-foreground')}>
                    {src.label}
                  </span>
                </button>
              );
            })}
          </div>
          {form.source && (
            <p className="text-xs text-muted-foreground mt-3 flex items-start gap-1.5">
              <KeyRound className="w-3.5 h-3.5 mt-0.5 shrink-0" />
              Activating will mint an MCP bearer token for your {SOURCE_OPTIONS.find((s) => s.id === form.source)?.label} agent.
              Paste it into the agent's config so it can call governed Stryda tools.
            </p>
          )}
        </div>
      </div>
    </div>
  );
}

function StepScope({
  form,
  update,
  scopes,
  scopesLoading,
  selectedScope,
  onCreateNewScope,
}: StepProps & {
  scopes: Scope[];
  scopesLoading: boolean;
  selectedScope: Scope | undefined;
  onCreateNewScope: () => void;
}) {
  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-xl font-semibold text-foreground mb-1">Authorization Scope</h2>
        <p className="text-sm text-muted-foreground">What is this agent permitted to do?</p>
      </div>

      {scopesLoading ? (
        <div className="flex items-center gap-2 text-muted-foreground py-8 justify-center">
          <Loader2 className="w-4 h-4 animate-spin" />
          <span className="text-sm">Loading scopes...</span>
        </div>
      ) : (
        <div className="space-y-4">
          <div>
            <label className="text-sm font-medium text-foreground mb-1.5 block">Select an existing scope</label>
            <div className="relative">
              <select
                value={form.scopeId ?? ''}
                onChange={(e) => update('scopeId', e.target.value || null)}
                className="flex h-9 w-full rounded-lg border border-input bg-transparent px-3 py-1 text-sm shadow-sm appearance-none cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring text-foreground"
              >
                <option value="">-- No scope selected --</option>
                {scopes.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
              <ChevronDown className="absolute right-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground pointer-events-none" />
            </div>
          </div>

          <div className="flex items-center gap-2">
            <span className="text-xs text-muted-foreground">or</span>
            <Button variant="link" className="text-sm p-0 h-auto" onClick={onCreateNewScope}>
              Create a new scope
            </Button>
          </div>

          {selectedScope && (
            <Card>
              <CardContent className="p-4 space-y-2">
                <div className="flex items-center gap-2">
                  <Shield className="w-4 h-4 text-violet-400" />
                  <span className="font-medium text-foreground">{selectedScope.name}</span>
                </div>
                {selectedScope.description && (
                  <p className="text-sm text-muted-foreground">{selectedScope.description}</p>
                )}
                {selectedScope.rules && selectedScope.rules.length > 0 && (
                  <div className="flex flex-wrap gap-1.5 pt-1">
                    {selectedScope.rules.slice(0, 6).map((r) => (
                      <Badge key={r.id} variant="secondary" className="text-xs">
                        {r.permission}: {r.level}
                      </Badge>
                    ))}
                    {selectedScope.rules.length > 6 && (
                      <Badge variant="outline" className="text-xs">
                        +{selectedScope.rules.length - 6} more
                      </Badge>
                    )}
                  </div>
                )}
              </CardContent>
            </Card>
          )}

          {!form.scopeId && (
            <div className="flex items-start gap-2 p-3 rounded-lg border border-amber-500/30 bg-amber-500/5">
              <AlertTriangle className="w-4 h-4 text-amber-400 mt-0.5 shrink-0" />
              <p className="text-sm text-amber-300">
                No scope selected. The agent will have no permissions until a scope is assigned.
              </p>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function StepBudget({ form, update }: StepProps) {
  const budgetFields = [
    { key: 'perRunCap' as const, label: 'Per-run cap' },
    { key: 'dailyCap' as const, label: 'Daily cap' },
    { key: 'monthlyCap' as const, label: 'Monthly cap' },
  ];
  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-xl font-semibold text-foreground mb-1">Budget Controls</h2>
        <p className="text-sm text-muted-foreground">Set spending limits for this agent.</p>
      </div>

      <div className="space-y-4">
        {budgetFields.map(({ key, label }) => (
          <div key={key}>
            <label className="text-sm font-medium text-foreground mb-1.5 flex items-center gap-1.5">
              <DollarSign className="w-4 h-4 text-muted-foreground" />
              {label}
            </label>
            <div className="relative">
              <span className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground text-sm">$</span>
              <Input
                type="number"
                min={0}
                step={0.01}
                value={form[key]}
                onChange={(e) => update(key, parseFloat(e.target.value) || 0)}
                className="pl-7"
              />
            </div>
          </div>
        ))}

        <div className="flex items-center gap-3 pt-2">
          <button
            onClick={() => update('alertAt80', !form.alertAt80)}
            className={cn(
              'relative w-10 h-5 rounded-full transition-colors',
              form.alertAt80 ? 'bg-violet-600' : 'bg-muted-foreground/30',
            )}
          >
            <span
              className={cn(
                'absolute top-0.5 w-4 h-4 rounded-full bg-white transition-transform',
                form.alertAt80 ? 'translate-x-5' : 'translate-x-0.5',
              )}
            />
          </button>
          <div className="flex items-center gap-1.5">
            <Bell className="w-4 h-4 text-muted-foreground" />
            <span className="text-sm text-foreground">Alert me at 80% of budget</span>
          </div>
        </div>
      </div>
    </div>
  );
}

function StepEscalation({ form, update }: StepProps) {
  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-xl font-semibold text-foreground mb-1">Escalation Routing</h2>
        <p className="text-sm text-muted-foreground">Where should approval requests be sent?</p>
      </div>

      <div className="space-y-4">
        <div>
          <label className="text-sm font-medium text-foreground mb-1.5 flex items-center gap-1.5">
            <Mail className="w-4 h-4 text-muted-foreground" />
            Escalation email <span className="text-destructive">*</span>
          </label>
          <Input
            type="email"
            value={form.escalationEmail}
            onChange={(e) => update('escalationEmail', e.target.value)}
            placeholder="ops@yourcompany.com"
          />
        </div>

        <div>
          <label className="text-sm font-medium text-foreground mb-1.5 flex items-center gap-1.5">
            <Clock className="w-4 h-4 text-muted-foreground" />
            Escalation timeout
          </label>
          <div className="relative">
            <select
              value={form.escalationTimeout}
              onChange={(e) => update('escalationTimeout', e.target.value)}
              className="flex h-9 w-full rounded-lg border border-input bg-transparent px-3 py-1 text-sm shadow-sm appearance-none cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring text-foreground"
            >
              {TIMEOUT_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
            <ChevronDown className="absolute right-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground pointer-events-none" />
          </div>
        </div>

        <div>
          <label className="text-sm font-medium text-foreground mb-1.5 flex items-center gap-1.5">
            <AlertTriangle className="w-4 h-4 text-muted-foreground" />
            Timeout action
          </label>
          <div className="relative">
            <select
              value={form.timeoutAction}
              onChange={(e) => update('timeoutAction', e.target.value)}
              className="flex h-9 w-full rounded-lg border border-input bg-transparent px-3 py-1 text-sm shadow-sm appearance-none cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring text-foreground"
            >
              {TIMEOUT_ACTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
            <ChevronDown className="absolute right-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground pointer-events-none" />
          </div>
        </div>
      </div>
    </div>
  );
}

function StepReview({
  form,
  selectedScope,
  saving,
  mcp,
  copied,
  onActivate,
  onCopy,
}: {
  form: FormData;
  selectedScope: Scope | undefined;
  saving: boolean;
  mcp: McpCredentials | null;
  copied: string | null;
  onActivate: () => void;
  onCopy: (text: string, label: string) => void;
}) {
  const sourceLabel = SOURCE_OPTIONS.find((s) => s.id === form.source)?.label ?? form.source;
  const timeoutLabel = TIMEOUT_OPTIONS.find((t) => t.value === form.escalationTimeout)?.label ?? form.escalationTimeout;
  const actionLabel = TIMEOUT_ACTIONS.find((a) => a.value === form.timeoutAction)?.label ?? form.timeoutAction;

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-xl font-semibold text-foreground mb-1">
          {mcp ? 'Agent Activated' : 'Review & Activate'}
        </h2>
        <p className="text-sm text-muted-foreground">
          {mcp
            ? `Paste this MCP credential into your ${sourceLabel} agent so it can call Stryda tools.`
            : 'Confirm your settings and activate the agent.'}
        </p>
      </div>

      <div className="space-y-4">
        {/* Identity */}
        <Card>
          <CardContent className="p-4 space-y-2">
            <h3 className="text-sm font-semibold text-muted-foreground uppercase tracking-wider">Identity</h3>
            <div className="grid grid-cols-[120px_1fr] gap-y-1.5 text-sm">
              <span className="text-muted-foreground">Name</span>
              <span className="text-foreground font-medium">{form.name}</span>
              {form.description && (
                <>
                  <span className="text-muted-foreground">Description</span>
                  <span className="text-foreground">{form.description}</span>
                </>
              )}
              <span className="text-muted-foreground">Host</span>
              <span className="text-foreground">{sourceLabel}</span>
            </div>
          </CardContent>
        </Card>

        {/* Scope */}
        <Card>
          <CardContent className="p-4 space-y-2">
            <h3 className="text-sm font-semibold text-muted-foreground uppercase tracking-wider">Scope</h3>
            {selectedScope ? (
              <div className="flex items-center gap-2">
                <Shield className="w-4 h-4 text-violet-400" />
                <span className="text-sm text-foreground font-medium">{selectedScope.name}</span>
              </div>
            ) : (
              <p className="text-sm text-amber-400">No scope assigned</p>
            )}
          </CardContent>
        </Card>

        {/* Budget */}
        <Card>
          <CardContent className="p-4 space-y-2">
            <h3 className="text-sm font-semibold text-muted-foreground uppercase tracking-wider">Budget</h3>
            <div className="grid grid-cols-[120px_1fr] gap-y-1.5 text-sm">
              <span className="text-muted-foreground">Per-run</span>
              <span className="text-foreground">${form.perRunCap.toFixed(2)}</span>
              <span className="text-muted-foreground">Daily</span>
              <span className="text-foreground">${form.dailyCap.toFixed(2)}</span>
              <span className="text-muted-foreground">Monthly</span>
              <span className="text-foreground">${form.monthlyCap.toFixed(2)}</span>
              <span className="text-muted-foreground">80% Alert</span>
              <span className="text-foreground">{form.alertAt80 ? 'Enabled' : 'Disabled'}</span>
            </div>
          </CardContent>
        </Card>

        {/* Escalation */}
        <Card>
          <CardContent className="p-4 space-y-2">
            <h3 className="text-sm font-semibold text-muted-foreground uppercase tracking-wider">Escalation</h3>
            <div className="grid grid-cols-[120px_1fr] gap-y-1.5 text-sm">
              <span className="text-muted-foreground">Email</span>
              <span className="text-foreground">{form.escalationEmail}</span>
              <span className="text-muted-foreground">Timeout</span>
              <span className="text-foreground">{timeoutLabel}</span>
              <span className="text-muted-foreground">Action</span>
              <span className="text-foreground">{actionLabel}</span>
            </div>
          </CardContent>
        </Card>

        {/* MCP credential (post-activation only) */}
        {mcp && (
          <Card className="border-violet-500/40 bg-violet-500/5">
            <CardContent className="p-4 space-y-3">
              <div className="flex items-center gap-2">
                <KeyRound className="w-4 h-4 text-violet-400" />
                <h3 className="text-sm font-semibold text-foreground">MCP Credential</h3>
                <Badge variant="outline" className="text-[10px] border-amber-500/40 text-amber-300">
                  Shown once
                </Badge>
              </div>
              <p className="text-xs text-muted-foreground">
                Copy this now. For security the bearer token is never shown again — you'll need to rotate if you lose it.
              </p>

              <div className="space-y-2">
                <div>
                  <p className="text-[10px] font-medium text-muted-foreground uppercase tracking-wider mb-1">Server URL</p>
                  <div className="flex items-center gap-2">
                    <code className="text-xs text-foreground bg-muted rounded px-2 py-1.5 flex-1 break-all">
                      {mcp.serverUrl}
                    </code>
                    <Button variant="outline" size="icon" onClick={() => onCopy(mcp.serverUrl, 'Server URL')}>
                      {copied === 'Server URL' ? <Check className="w-4 h-4 text-emerald-400" /> : <Copy className="w-4 h-4" />}
                    </Button>
                  </div>
                </div>
                <div>
                  <p className="text-[10px] font-medium text-muted-foreground uppercase tracking-wider mb-1">Bearer Token</p>
                  <div className="flex items-center gap-2">
                    <code className="text-xs text-foreground bg-muted rounded px-2 py-1.5 flex-1 break-all font-mono">
                      {mcp.bearerToken}
                    </code>
                    <Button variant="outline" size="icon" onClick={() => onCopy(mcp.bearerToken, 'Bearer Token')}>
                      {copied === 'Bearer Token' ? <Check className="w-4 h-4 text-emerald-400" /> : <Copy className="w-4 h-4" />}
                    </Button>
                  </div>
                </div>
              </div>

              <PlatformInstructions source={form.source} serverUrl={mcp.serverUrl} token={mcp.bearerToken} onCopy={onCopy} copied={copied} />
            </CardContent>
          </Card>
        )}
      </div>

      {!mcp && (
        <Button size="lg" className="w-full" disabled={saving} onClick={onActivate}>
          {saving ? (
            <>
              <Loader2 className="w-4 h-4 animate-spin" />
              Activating...
            </>
          ) : (
            'Activate Agent'
          )}
        </Button>
      )}
    </div>
  );
}

/* ════════════════════════════════════════════════════════════════
   Per-platform paste-in snippet. Each host platform has a different
   way to inject the MCP bearer; we show the right one for the source
   the user picked in step 1.
   ════════════════════════════════════════════════════════════════ */

function PlatformInstructions({
  source,
  serverUrl,
  token,
  onCopy,
  copied,
}: {
  source: SourceType | null;
  serverUrl: string;
  token: string;
  onCopy: (text: string, label: string) => void;
  copied: string | null;
}) {
  if (!source) return null;

  const snippet = buildPlatformSnippet(source, serverUrl, token);
  const steps = PLATFORM_STEPS[source];
  return (
    <div className="space-y-2 pt-2 border-t border-border/60">
      <p className="text-[10px] font-medium text-muted-foreground uppercase tracking-wider">
        Paste into {SOURCE_OPTIONS.find((s) => s.id === source)?.label}
      </p>
      <ol className="list-decimal list-inside space-y-1 text-xs text-muted-foreground">
        {steps.map((s, i) => (
          <li key={i}>{s}</li>
        ))}
      </ol>
      <div className="flex items-start gap-2">
        <pre className="text-[11px] text-foreground bg-muted rounded px-2 py-2 flex-1 overflow-x-auto whitespace-pre-wrap break-all">
          {snippet}
        </pre>
        <Button variant="outline" size="icon" onClick={() => onCopy(snippet, 'Snippet')}>
          {copied === 'Snippet' ? <Check className="w-4 h-4 text-emerald-400" /> : <Copy className="w-4 h-4" />}
        </Button>
      </div>
    </div>
  );
}

const PLATFORM_STEPS: Record<SourceType, string[]> = {
  zapier: [
    'Add a "Webhooks by Zapier" → "Custom Request" action to your Zap.',
    'Method: POST, URL: the Server URL above.',
    'Headers: Authorization: Bearer <token>. Content-Type: application/json.',
  ],
  n8n: [
    'Add an "HTTP Request" node to your workflow.',
    'Method: POST, URL: the Server URL above.',
    'Authentication: Header Auth → Name: Authorization, Value: Bearer <token>.',
  ],
  make: [
    'Add the "HTTP — Make a Request" module.',
    'Method: POST, URL: the Server URL above.',
    'Headers → Add: Authorization: Bearer <token>.',
  ],
  gumloop: [
    'Add an "HTTP Request" node to your flow.',
    'Method: POST, URL: the Server URL above.',
    'Under Headers, add: Authorization: Bearer <token>.',
  ],
  elevenlabs: [
    'In the Conversational AI agent settings, open "Tools".',
    'Add a custom tool pointing to the Server URL above.',
    'Set header Authorization: Bearer <token>.',
  ],
};

function buildPlatformSnippet(_source: SourceType, serverUrl: string, token: string): string {
  // All five platforms share the same shape — HTTP POST with a bearer header.
  // We print a curl-style snippet that maps cleanly onto each host's HTTP-node
  // fields; users copy the URL + header rows into the node UI.
  return [
    `POST ${serverUrl}`,
    `Authorization: Bearer ${token}`,
    `Content-Type: application/json`,
    ``,
    `{"jsonrpc":"2.0","id":1,"method":"tools/list"}`,
  ].join('\n');
}

/* ════════════════════════════════════════════════════════════════
   Main component
   ════════════════════════════════════════════════════════════════ */

export default function AgentRegistrationPage() {
  usePageTitle('Register Agent');
  const navigate = useNavigate();
  const [step, setStep] = useState(0);
  const [saving, setSaving] = useState(false);
  const [copied, setCopied] = useState<string | null>(null);

  const [scopes, setScopes] = useState<Scope[]>([]);
  const [scopesLoading, setScopesLoading] = useState(false);

  const [form, setForm] = useState<FormData>({
    name: '',
    description: '',
    source: null,
    scopeId: null,
    perRunCap: 1.0,
    dailyCap: 10.0,
    monthlyCap: 100.0,
    alertAt80: true,
    escalationEmail: '',
    escalationTimeout: '4h',
    timeoutAction: 'auto-reject',
  });

  // Populated after successful activation. Plaintext bearer lives only in
  // component memory — the backend never returns it again.
  const [mcp, setMcp] = useState<McpCredentials | null>(null);

  // Fetch scopes when user reaches step 2
  useEffect(() => {
    if (step === 1 && scopes.length === 0) {
      setScopesLoading(true);
      apiFetch<{ scopes: Scope[] } | Scope[]>('/api/governance/scopes')
        .then((data) => {
          const list = Array.isArray(data) ? data : data?.scopes ?? [];
          setScopes(list);
        })
        .catch(() => setScopes([]))
        .finally(() => setScopesLoading(false));
    }
  }, [step, scopes.length]);

  const update: UpdateFn = useCallback((key, val) => {
    setForm((prev) => ({ ...prev, [key]: val }));
  }, []);

  const selectedScope = useMemo(
    () => scopes.find((s) => s.id === form.scopeId),
    [scopes, form.scopeId],
  );

  const canProceed = (): boolean => {
    switch (step) {
      case 0:
        return form.name.trim().length > 0 && form.source !== null;
      case 1:
        return true;
      case 2:
        return form.perRunCap > 0 && form.dailyCap > 0 && form.monthlyCap > 0;
      case 3:
        return form.escalationEmail.trim().length > 0;
      default:
        return true;
    }
  };

  const handleCopy = useCallback((text: string, label: string) => {
    navigator.clipboard.writeText(text).catch(() => {});
    setCopied(label);
    toast({ title: `${label} copied`, variant: 'success', duration: 2000 });
    setTimeout(() => setCopied(null), 2000);
  }, []);

  // ── Activate: create agent + mint MCP token + surface credentials ────────
  const handleActivate = async () => {
    if (saving || mcp || !form.source) return;
    setSaving(true);
    try {
      // 1. Create the governed agent. Backend accepts the full wizard shape
      // as of 2026-04-20 (see routes_agents.py CreateAgentRequest).
      const sourceOpt = SOURCE_OPTIONS.find((s) => s.id === form.source);
      await apiFetch('/api/agents', {
        method: 'POST',
        body: JSON.stringify({
          name: form.name,
          goal: form.description,
          // Governance fields the wizard collects — consumed by the
          // extended CreateAgentRequest and persisted into Agent.guardrails_config.
          source_platform: form.source,
          scope_id: form.scopeId,
          budget: {
            per_run: form.perRunCap,
            daily: form.dailyCap,
            monthly: form.monthlyCap,
            alert_at_80: form.alertAt80,
          },
          escalation: {
            email: form.escalationEmail,
            timeout: form.escalationTimeout,
            timeout_action: form.timeoutAction,
          },
          // Surface per-run cap into the existing hard-enforced column too.
          max_cost_per_run: form.perRunCap,
        }),
      });

      // 2. Mint an MCP client token for the agent's host platform. Backend
      // maps the platform label into the MCPClientToken.label so audit rows
      // read "gumloop — Lead Qualifier Bot" not a blind UUID.
      const mcpResp = await apiFetch<{
        id: string;
        bearer_token?: string;
        token_prefix?: string;
      }>('/api/mcp/clients', {
        method: 'POST',
        body: JSON.stringify({
          name: `${form.name} (${sourceOpt?.label ?? form.source})`,
          kind: sourceOpt?.mcpKind ?? 'custom',
        }),
      });

      if (!mcpResp.bearer_token) {
        throw new Error('MCP server did not return a bearer token');
      }

      // 3. Look up the server URL (same endpoint onboarding uses).
      const cfg = await apiFetch<{ mcp_url: string }>(
        `/api/mcp/clients/${mcpResp.id}/config`,
      );

      setMcp({
        clientId: mcpResp.id,
        bearerToken: mcpResp.bearer_token,
        serverUrl: cfg.mcp_url,
      });

      toast({
        title: 'Agent activated',
        description: 'Copy the MCP credential below — it is shown once.',
        variant: 'success',
      });
    } catch (e) {
      toast({
        title: 'Failed to register agent',
        description: (e as Error).message,
        variant: 'destructive',
      });
    } finally {
      setSaving(false);
    }
  };

  const ProgressDots = () => (
    <div className="flex items-center justify-center gap-2 mb-8">
      {STEP_LABELS.map((label, i) => (
        <div key={label} className="flex items-center gap-2">
          <button
            onClick={() => i < step && setStep(i)}
            disabled={i > step || !!mcp}
            className={cn(
              'flex items-center justify-center w-8 h-8 rounded-full text-xs font-semibold transition-all',
              i === step
                ? 'bg-violet-600 text-white'
                : i < step
                  ? 'bg-violet-600/20 text-violet-400 cursor-pointer hover:bg-violet-600/30'
                  : 'bg-muted text-muted-foreground',
            )}
          >
            {i < step ? <Check className="w-4 h-4" /> : i + 1}
          </button>
          <span
            className={cn(
              'text-xs font-medium hidden sm:inline',
              i === step ? 'text-foreground' : 'text-muted-foreground',
            )}
          >
            {label}
          </span>
          {i < STEP_LABELS.length - 1 && (
            <div className={cn('w-8 h-px', i < step ? 'bg-violet-600/40' : 'bg-border')} />
          )}
        </div>
      ))}
    </div>
  );

  return (
    <div className="min-h-screen bg-background p-6 md:p-10 animate-fade-in">
      <div className="max-w-2xl mx-auto">
        <div className="flex items-center gap-3 mb-8">
          <Button variant="ghost" size="icon" onClick={() => navigate(-1)}>
            <ArrowLeft className="w-5 h-5" />
          </Button>
          <div>
            <h1 className="text-2xl font-bold text-foreground">Register Agent</h1>
            <p className="text-sm text-muted-foreground">Set up a new AI agent with governance controls</p>
          </div>
        </div>

        <ProgressDots />

        <Card>
          <CardContent className="p-6">
            {step === 0 && <StepIdentity form={form} update={update} />}
            {step === 1 && (
              <StepScope
                form={form}
                update={update}
                scopes={scopes}
                scopesLoading={scopesLoading}
                selectedScope={selectedScope}
                onCreateNewScope={() => navigate('/scopes/new')}
              />
            )}
            {step === 2 && <StepBudget form={form} update={update} />}
            {step === 3 && <StepEscalation form={form} update={update} />}
            {step === 4 && (
              <StepReview
                form={form}
                selectedScope={selectedScope}
                saving={saving}
                mcp={mcp}
                copied={copied}
                onActivate={handleActivate}
                onCopy={handleCopy}
              />
            )}
          </CardContent>
        </Card>

        {step < 4 && (
          <div className="flex items-center justify-between mt-6">
            <Button variant="outline" onClick={() => setStep((s) => s - 1)} disabled={step === 0}>
              <ArrowLeft className="w-4 h-4" />
              Back
            </Button>
            <Button onClick={() => setStep((s) => s + 1)} disabled={!canProceed()}>
              Next
              <ArrowRight className="w-4 h-4" />
            </Button>
          </div>
        )}

        {step === 4 && (
          <div className="flex items-center justify-between mt-6">
            {!mcp ? (
              <Button variant="outline" onClick={() => setStep((s) => s - 1)} disabled={saving}>
                <ArrowLeft className="w-4 h-4" />
                Back
              </Button>
            ) : (
              <div />
            )}
            {mcp && (
              <Button onClick={() => navigate(`/agents/${mcp.clientId}`)}>
                Go to Agent
                <ExternalLink className="w-4 h-4" />
              </Button>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
