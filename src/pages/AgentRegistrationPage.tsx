import { useState, useEffect, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  ArrowLeft,
  ArrowRight,
  Bot,
  Webhook,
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

type SourceType = 'zapier' | 'n8n' | 'make' | 'gumloop' | 'elevenlabs' | 'custom';

interface FormData {
  // Step 1
  name: string;
  description: string;
  source: SourceType | null;
  // Step 2
  scopeId: string | null;
  // Step 3
  perRunCap: number;
  dailyCap: number;
  monthlyCap: number;
  alertAt80: boolean;
  // Step 4
  escalationEmail: string;
  escalationTimeout: string;
  timeoutAction: string;
}

/* ════════════════════════════════════════════════════════════════
   Source options
   ════════════════════════════════════════════════════════════════ */

const SOURCE_OPTIONS: { id: SourceType; label: string; icon: React.ElementType; color: string }[] = [
  { id: 'zapier', label: 'Zapier', icon: Blocks, color: 'text-orange-500' },
  { id: 'n8n', label: 'n8n', icon: Cpu, color: 'text-red-400' },
  { id: 'make', label: 'Make', icon: Wand2, color: 'text-violet-400' },
  { id: 'gumloop', label: 'Gumloop', icon: Bot, color: 'text-emerald-400' },
  { id: 'elevenlabs', label: 'ElevenLabs', icon: Mic2, color: 'text-blue-400' },
  { id: 'custom', label: 'Custom Webhook', icon: Webhook, color: 'text-amber-400' },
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
   Component
   ════════════════════════════════════════════════════════════════ */

export default function AgentRegistrationPage() {
  usePageTitle('Register Agent');
  const navigate = useNavigate();
  const [step, setStep] = useState(0);
  const [saving, setSaving] = useState(false);
  const [copied, setCopied] = useState(false);

  // Scopes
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

  // Stable webhook URL (generate once when source changes)
  const [generatedWebhookUrl, setGeneratedWebhookUrl] = useState('');
  useEffect(() => {
    if (form.source) {
      const id = crypto.randomUUID?.()?.slice(0, 8) ?? 'xxxxxxxx';
      setGeneratedWebhookUrl(`https://hooks.stryda.ai/agents/${form.source}/${id}`);
    } else {
      setGeneratedWebhookUrl('');
    }
  }, [form.source]);

  // Fetch scopes when reaching step 2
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

  const update = useCallback(<K extends keyof FormData>(key: K, val: FormData[K]) => {
    setForm((prev) => ({ ...prev, [key]: val }));
  }, []);

  const selectedScope = scopes.find((s) => s.id === form.scopeId);

  /* ── Validation ─────────────────────────────────────────────── */

  const canProceed = (): boolean => {
    switch (step) {
      case 0:
        return form.name.trim().length > 0 && form.source !== null;
      case 1:
        return true; // scope is recommended but not required
      case 2:
        return form.perRunCap > 0 && form.dailyCap > 0 && form.monthlyCap > 0;
      case 3:
        return form.escalationEmail.trim().length > 0;
      default:
        return true;
    }
  };

  /* ── Copy webhook URL ───────────────────────────────────────── */

  const copyWebhook = () => {
    navigator.clipboard.writeText(generatedWebhookUrl).catch(() => {});
    setCopied(true);
    toast({ title: 'Webhook URL copied', variant: 'success', duration: 2000 });
    setTimeout(() => setCopied(false), 2000);
  };

  /* ── Submit ─────────────────────────────────────────────────── */

  const handleActivate = async () => {
    if (saving) return;
    setSaving(true);
    try {
      await apiFetch('/api/agents', {
        method: 'POST',
        body: JSON.stringify({
          name: form.name,
          description: form.description,
          source: form.source,
          webhookUrl: generatedWebhookUrl,
          scopeId: form.scopeId,
          budget: {
            perRun: form.perRunCap,
            daily: form.dailyCap,
            monthly: form.monthlyCap,
            alertAt80: form.alertAt80,
          },
          escalation: {
            email: form.escalationEmail,
            timeout: form.escalationTimeout,
            timeoutAction: form.timeoutAction,
          },
        }),
      });
      toast({ title: 'Agent registered', description: form.name, variant: 'success' });
      navigate('/dashboard');
    } catch (e) {
      toast({ title: 'Failed to register agent', description: (e as Error).message, variant: 'destructive' });
      setSaving(false);
    }
  };

  /* ── Progress dots ──────────────────────────────────────────── */

  const ProgressDots = () => (
    <div className="flex items-center justify-center gap-2 mb-8">
      {STEP_LABELS.map((label, i) => (
        <div key={label} className="flex items-center gap-2">
          <button
            onClick={() => i < step && setStep(i)}
            disabled={i > step}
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
            <div
              className={cn(
                'w-8 h-px',
                i < step ? 'bg-violet-600/40' : 'bg-border',
              )}
            />
          )}
        </div>
      ))}
    </div>
  );

  /* ── Step 1: Identity ───────────────────────────────────────── */

  const StepIdentity = () => (
    <div className="space-y-6">
      <div>
        <h2 className="text-xl font-semibold text-foreground mb-1">Agent Identity</h2>
        <p className="text-sm text-muted-foreground">Name your agent and choose how it connects.</p>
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
            Source Type <span className="text-destructive">*</span>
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
        </div>

        {form.source && (
          <div className="rounded-lg border border-border bg-muted/50 p-4">
            <p className="text-xs font-medium text-muted-foreground mb-2">Webhook URL (generated on activation)</p>
            <code className="text-sm text-foreground break-all">{generatedWebhookUrl}</code>
          </div>
        )}
      </div>
    </div>
  );

  /* ── Step 2: Authorization Scope ────────────────────────────── */

  const StepScope = () => (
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
            <Button variant="link" className="text-sm p-0 h-auto" onClick={() => navigate('/scopes/new')}>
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

  /* ── Step 3: Budget Controls ────────────────────────────────── */

  const StepBudget = () => (
    <div className="space-y-6">
      <div>
        <h2 className="text-xl font-semibold text-foreground mb-1">Budget Controls</h2>
        <p className="text-sm text-muted-foreground">Set spending limits for this agent.</p>
      </div>

      <div className="space-y-4">
        {([
          { key: 'perRunCap' as const, label: 'Per-run cap', icon: DollarSign },
          { key: 'dailyCap' as const, label: 'Daily cap', icon: DollarSign },
          { key: 'monthlyCap' as const, label: 'Monthly cap', icon: DollarSign },
        ]).map(({ key, label, icon: Icon }) => (
          <div key={key}>
            <label className="text-sm font-medium text-foreground mb-1.5 flex items-center gap-1.5">
              <Icon className="w-4 h-4 text-muted-foreground" />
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

  /* ── Step 4: Escalation Routing ─────────────────────────────── */

  const StepEscalation = () => (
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

  /* ── Step 5: Review & Activate ──────────────────────────────── */

  const StepReview = () => {
    const sourceLabel = SOURCE_OPTIONS.find((s) => s.id === form.source)?.label ?? form.source;
    const timeoutLabel = TIMEOUT_OPTIONS.find((t) => t.value === form.escalationTimeout)?.label ?? form.escalationTimeout;
    const actionLabel = TIMEOUT_ACTIONS.find((a) => a.value === form.timeoutAction)?.label ?? form.timeoutAction;

    return (
      <div className="space-y-6">
        <div>
          <h2 className="text-xl font-semibold text-foreground mb-1">Review & Activate</h2>
          <p className="text-sm text-muted-foreground">Confirm your settings and activate the agent.</p>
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
                <span className="text-muted-foreground">Source</span>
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

          {/* Webhook URL */}
          <Card>
            <CardContent className="p-4 space-y-2">
              <h3 className="text-sm font-semibold text-muted-foreground uppercase tracking-wider">Webhook URL</h3>
              <div className="flex items-center gap-2">
                <code className="text-sm text-foreground bg-muted rounded px-2 py-1 flex-1 break-all">
                  {generatedWebhookUrl}
                </code>
                <Button variant="outline" size="icon" onClick={copyWebhook}>
                  {copied ? <Check className="w-4 h-4 text-emerald-400" /> : <Copy className="w-4 h-4" />}
                </Button>
              </div>
            </CardContent>
          </Card>
        </div>

        <Button
          size="lg"
          className="w-full"
          disabled={saving}
          onClick={handleActivate}
        >
          {saving ? (
            <>
              <Loader2 className="w-4 h-4 animate-spin" />
              Activating...
            </>
          ) : (
            'Activate Agent'
          )}
        </Button>
      </div>
    );
  };

  /* ── Render ─────────────────────────────────────────────────── */

  const steps = [StepIdentity, StepScope, StepBudget, StepEscalation, StepReview];
  const CurrentStep = steps[step];

  return (
    <div className="min-h-screen bg-background p-6 md:p-10 animate-fade-in">
      <div className="max-w-2xl mx-auto">
        {/* Header */}
        <div className="flex items-center gap-3 mb-8">
          <Button variant="ghost" size="icon" onClick={() => navigate(-1)}>
            <ArrowLeft className="w-5 h-5" />
          </Button>
          <div>
            <h1 className="text-2xl font-bold text-foreground">Register Agent</h1>
            <p className="text-sm text-muted-foreground">Set up a new AI agent with governance controls</p>
          </div>
        </div>

        {/* Progress */}
        <ProgressDots />

        {/* Step content */}
        <Card>
          <CardContent className="p-6">
            <CurrentStep />
          </CardContent>
        </Card>

        {/* Navigation */}
        {step < 4 && (
          <div className="flex items-center justify-between mt-6">
            <Button
              variant="outline"
              onClick={() => setStep((s) => s - 1)}
              disabled={step === 0}
            >
              <ArrowLeft className="w-4 h-4" />
              Back
            </Button>
            <Button
              onClick={() => setStep((s) => s + 1)}
              disabled={!canProceed()}
            >
              Next
              <ArrowRight className="w-4 h-4" />
            </Button>
          </div>
        )}

        {step === 4 && (
          <div className="flex items-center justify-start mt-6">
            <Button
              variant="outline"
              onClick={() => setStep((s) => s - 1)}
            >
              <ArrowLeft className="w-4 h-4" />
              Back
            </Button>
          </div>
        )}
      </div>
    </div>
  );
}
