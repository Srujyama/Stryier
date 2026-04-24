/**
 * Visual policy-builder wizard — replaces the API-only "coming soon" toast.
 *
 * Five steps, one enforcement decision per policy: policy-type → scope →
 * threshold → action → preview. Every path matches the PolicyCreate schema
 * in backend/routes_policies.py exactly — no invented fields.
 */

import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { ChevronLeft, ChevronRight, CheckCircle2, AlertTriangle, OctagonAlert, Pause, FileText, Gauge } from 'lucide-react';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from '../ui/dialog';
import { authedFetch } from '../../lib/authedFetch';
import { toast } from '../../hooks/useToast';

// Matches backend VALID_POLICY_TYPES (backend/routes_policies.py:23)
type PolicyType = 'cost_limit' | 'rate_limit' | 'pii_handling' | 'content_filter' | 'approval' | 'timeout';
// Matches VALID_ENFORCEMENT_ACTIONS
type EnforcementAction = 'block' | 'pause' | 'alert' | 'log';
// Matches VALID_SCOPES
type PolicyScope = 'all' | 'workflows' | 'agents' | 'chatbots';
type Severity = 'critical' | 'high' | 'medium' | 'low';

interface PolicyTypeMeta {
  value: PolicyType;
  label: string;
  description: string;
  icon: typeof Gauge;
  defaultAction: EnforcementAction;
  defaultSeverity: Severity;
  configField: {
    key: string;
    label: string;
    placeholder: string;
    type: 'number' | 'text';
    unit?: string;
  } | null;
}

const POLICY_TYPES: PolicyTypeMeta[] = [
  {
    value: 'cost_limit',
    label: 'Cost cap',
    description: 'Block or escalate any action whose estimated cost exceeds a threshold.',
    icon: Gauge,
    defaultAction: 'block',
    defaultSeverity: 'high',
    configField: { key: 'max_cost_usd', label: 'Max cost per action', placeholder: '50', type: 'number', unit: '$' },
  },
  {
    value: 'approval',
    label: 'Require approval',
    description: 'Pause the action and notify an approver. Resumes on approve, denies on reject.',
    icon: Pause,
    defaultAction: 'pause',
    defaultSeverity: 'medium',
    configField: null,
  },
  {
    value: 'rate_limit',
    label: 'Rate limit',
    description: 'Cap how often an action can fire. Exceeds → configured enforcement.',
    icon: Gauge,
    defaultAction: 'pause',
    defaultSeverity: 'medium',
    configField: { key: 'max_per_hour', label: 'Max per hour', placeholder: '100', type: 'number' },
  },
  {
    value: 'pii_handling',
    label: 'PII guard',
    description: 'Detect PII in tool arguments and block, pause, or log the action.',
    icon: AlertTriangle,
    defaultAction: 'block',
    defaultSeverity: 'critical',
    configField: null,
  },
  {
    value: 'content_filter',
    label: 'Content filter',
    description: 'Block actions that contain any of a list of blocked keywords.',
    icon: FileText,
    defaultAction: 'block',
    defaultSeverity: 'high',
    configField: { key: 'keywords', label: 'Comma-separated keywords', placeholder: 'password, credit_card, ssn', type: 'text' },
  },
  {
    value: 'timeout',
    label: 'Timeout',
    description: 'Kill an action that exceeds a wall-clock budget.',
    icon: Gauge,
    defaultAction: 'log',
    defaultSeverity: 'low',
    configField: { key: 'max_seconds', label: 'Max wall-clock seconds', placeholder: '30', type: 'number', unit: 's' },
  },
];

const SCOPE_OPTIONS: { value: PolicyScope; label: string; description: string }[] = [
  { value: 'all', label: 'All actions', description: 'Evaluate against every check_action on this account.' },
  { value: 'agents', label: 'Agent actions only', description: 'Only fire when the calling source is a registered agent.' },
  { value: 'workflows', label: 'Workflow runs only', description: 'Only fire on workflow-triggered actions.' },
  { value: 'chatbots', label: 'Chatbot actions only', description: 'Only fire on chat-originated actions.' },
];

const ACTION_OPTIONS: { value: EnforcementAction; label: string; description: string; decisionClass: string }[] = [
  { value: 'block', label: 'Block', description: 'Deny the action. Agent receives decision=deny.', decisionClass: 'text-[color:var(--decision-deny)]' },
  { value: 'pause', label: 'Escalate', description: 'Pause for human approval. Agent receives decision=escalate.', decisionClass: 'text-[color:var(--decision-escalate)]' },
  { value: 'alert', label: 'Alert', description: 'Allow the action but send a notification to configured channels.', decisionClass: 'text-foreground' },
  { value: 'log', label: 'Log only', description: 'Allow the action. Record a ledger row for audit.', decisionClass: 'text-muted-foreground' },
];

const SEVERITY_OPTIONS: Severity[] = ['low', 'medium', 'high', 'critical'];

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export function PolicyWizard({ open, onOpenChange }: Props) {
  const qc = useQueryClient();
  const [step, setStep] = useState(0);
  const [policyType, setPolicyType] = useState<PolicyType | ''>('');
  const [scope, setScope] = useState<PolicyScope>('all');
  const [configValue, setConfigValue] = useState('');
  const [enforcementAction, setEnforcementAction] = useState<EnforcementAction | ''>('');
  const [severity, setSeverity] = useState<Severity>('medium');
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');

  const selectedMeta = POLICY_TYPES.find((t) => t.value === policyType) || null;
  const selectedScope = SCOPE_OPTIONS.find((s) => s.value === scope) || SCOPE_OPTIONS[0];
  const selectedAction = ACTION_OPTIONS.find((a) => a.value === enforcementAction) || null;

  function reset() {
    setStep(0);
    setPolicyType('');
    setScope('all');
    setConfigValue('');
    setEnforcementAction('');
    setSeverity('medium');
    setName('');
    setDescription('');
  }

  const create = useMutation({
    mutationFn: async () => {
      if (!policyType || !selectedMeta || !enforcementAction) throw new Error('wizard state incomplete');
      const config: Record<string, unknown> = {};
      if (selectedMeta.configField && configValue.trim()) {
        if (selectedMeta.configField.type === 'number') {
          const n = Number(configValue);
          if (Number.isFinite(n)) config[selectedMeta.configField.key] = n;
        } else if (selectedMeta.configField.key === 'keywords') {
          config.keywords = configValue.split(',').map((s) => s.trim()).filter(Boolean);
        } else {
          config[selectedMeta.configField.key] = configValue.trim();
        }
      }
      const resolvedName = name.trim() || defaultName();
      return authedFetch<{ id: string }>('/api/governance/policies', {
        method: 'POST',
        body: JSON.stringify({
          name: resolvedName,
          description: description.trim(),
          policy_type: policyType,
          severity,
          config,
          status: 'active',
          enforcement_action: enforcementAction,
          scope,
        }),
      });
    },
    onSuccess: () => {
      toast({ title: 'Policy created', description: `${name.trim() || defaultName()} is active.`, variant: 'success' });
      qc.invalidateQueries({ queryKey: ['governance', 'policies'] });
      reset();
      onOpenChange(false);
    },
    onError: (e: Error) => {
      toast({ title: 'Create failed', description: e.message, variant: 'destructive' });
    },
  });

  function defaultName(): string {
    if (!selectedMeta) return 'Untitled policy';
    if (selectedMeta.configField && configValue) {
      const unit = selectedMeta.configField.unit || '';
      return `${selectedMeta.label}: ${unit}${configValue}${selectedMeta.configField.unit === 's' ? '' : ''}`.trim();
    }
    return `${selectedMeta.label} (${scope})`;
  }

  const steps = [
    {
      title: 'Pick a policy type',
      subtitle: 'Each type handles one enforcement decision.',
      canAdvance: () => !!policyType,
      body: (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
          {POLICY_TYPES.map((t) => {
            const Icon = t.icon;
            const active = policyType === t.value;
            return (
              <button
                key={t.value}
                onClick={() => {
                  setPolicyType(t.value);
                  setEnforcementAction(t.defaultAction);
                  setSeverity(t.defaultSeverity);
                }}
                className={`text-left p-3 rounded-md border transition-colors ${
                  active ? 'border-primary bg-primary/5' : 'border-border hover:bg-muted/50'
                }`}
              >
                <div className="flex items-center gap-2 text-sm font-medium">
                  <Icon size={14} /> {t.label}
                </div>
                <div className="text-xs text-muted-foreground mt-1 leading-snug">{t.description}</div>
              </button>
            );
          })}
        </div>
      ),
    },
    {
      title: 'Apply to',
      subtitle: 'Narrow which calls this policy evaluates against.',
      canAdvance: () => true,
      body: (
        <div className="space-y-2">
          {SCOPE_OPTIONS.map((s) => (
            <label
              key={s.value}
              className={`flex items-start gap-3 p-3 rounded-md border cursor-pointer transition-colors ${
                scope === s.value ? 'border-primary bg-primary/5' : 'border-border hover:bg-muted/50'
              }`}
            >
              <input
                type="radio"
                name="scope"
                checked={scope === s.value}
                onChange={() => setScope(s.value)}
                className="mt-0.5 accent-primary"
              />
              <div>
                <div className="text-sm font-medium">{s.label}</div>
                <div className="text-xs text-muted-foreground mt-0.5">{s.description}</div>
              </div>
            </label>
          ))}
        </div>
      ),
    },
    {
      title: selectedMeta?.configField ? 'Set the threshold' : 'Confirm threshold',
      subtitle: selectedMeta?.configField
        ? 'The value this policy checks against. Empty = no numeric threshold, enforcement fires on type match only.'
        : `${selectedMeta?.label || 'This policy'} has no numeric threshold — the trigger is the event itself.`,
      canAdvance: () => true,
      body: selectedMeta?.configField ? (
        <div>
          <label className="text-xs font-medium text-muted-foreground uppercase tracking-wide">
            {selectedMeta.configField.label}
          </label>
          <div className="flex items-center gap-2 mt-2">
            {selectedMeta.configField.unit && selectedMeta.configField.unit !== 's' && (
              <span className="text-sm text-muted-foreground font-mono">{selectedMeta.configField.unit}</span>
            )}
            <input
              type={selectedMeta.configField.type === 'number' ? 'number' : 'text'}
              placeholder={selectedMeta.configField.placeholder}
              value={configValue}
              onChange={(e) => setConfigValue(e.target.value)}
              className="flex-1 px-3 py-2 text-sm bg-muted/50 border border-border rounded-md focus:outline-none focus:ring-2 focus:ring-ring/20"
              autoFocus
            />
            {selectedMeta.configField.unit === 's' && (
              <span className="text-sm text-muted-foreground font-mono">seconds</span>
            )}
          </div>
        </div>
      ) : (
        <div className="p-4 rounded-md border border-border bg-muted/30 text-sm text-muted-foreground">
          This policy has no threshold field — every matching action triggers enforcement.
        </div>
      ),
    },
    {
      title: 'On match, do what?',
      subtitle: 'The outcome Stryda returns to the agent when this policy fires.',
      canAdvance: () => !!enforcementAction,
      body: (
        <div className="space-y-2">
          {ACTION_OPTIONS.map((a) => (
            <label
              key={a.value}
              className={`flex items-start gap-3 p-3 rounded-md border cursor-pointer transition-colors ${
                enforcementAction === a.value ? 'border-primary bg-primary/5' : 'border-border hover:bg-muted/50'
              }`}
            >
              <input
                type="radio"
                name="enforcement"
                checked={enforcementAction === a.value}
                onChange={() => setEnforcementAction(a.value)}
                className="mt-0.5 accent-primary"
              />
              <div>
                <div className={`text-sm font-medium ${a.decisionClass}`}>{a.label}</div>
                <div className="text-xs text-muted-foreground mt-0.5">{a.description}</div>
              </div>
            </label>
          ))}
          <div className="pt-2 border-t border-border mt-3">
            <label className="text-xs font-medium text-muted-foreground uppercase tracking-wide">Severity</label>
            <div className="flex gap-2 mt-2">
              {SEVERITY_OPTIONS.map((s) => (
                <button
                  key={s}
                  onClick={() => setSeverity(s)}
                  className={`px-3 py-1 text-xs font-mono rounded border ${
                    severity === s ? 'border-primary bg-primary/10' : 'border-border hover:bg-muted/50'
                  }`}
                >
                  {s}
                </button>
              ))}
            </div>
          </div>
        </div>
      ),
    },
    {
      title: 'Name it + preview',
      subtitle: 'This is the row that will land in Stryda. Edit the name, add a description, review.',
      canAdvance: () => true,
      body: (
        <div className="space-y-4">
          <div>
            <label className="text-xs font-medium text-muted-foreground uppercase tracking-wide">Policy name</label>
            <input
              type="text"
              placeholder={defaultName()}
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="w-full mt-2 px-3 py-2 text-sm bg-muted/50 border border-border rounded-md focus:outline-none focus:ring-2 focus:ring-ring/20"
              autoFocus
            />
          </div>
          <div>
            <label className="text-xs font-medium text-muted-foreground uppercase tracking-wide">Description (optional)</label>
            <textarea
              placeholder="Why this policy exists — context for a reviewer."
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              rows={2}
              className="w-full mt-2 px-3 py-2 text-sm bg-muted/50 border border-border rounded-md focus:outline-none focus:ring-2 focus:ring-ring/20 resize-none"
            />
          </div>
          <div className="p-4 rounded-md border border-border bg-muted/30 space-y-2 text-sm">
            <div className="text-xs font-semibold text-muted-foreground uppercase tracking-wide">Preview</div>
            <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs font-mono">
              <span><span className="text-muted-foreground">type:</span> {policyType || '—'}</span>
              <span><span className="text-muted-foreground">scope:</span> {scope}</span>
              <span><span className="text-muted-foreground">action:</span> <span className={selectedAction?.decisionClass}>{enforcementAction || '—'}</span></span>
              <span><span className="text-muted-foreground">severity:</span> {severity}</span>
              {selectedMeta?.configField && configValue && (
                <span>
                  <span className="text-muted-foreground">{selectedMeta.configField.key}:</span>{' '}
                  {selectedMeta.configField.unit || ''}{configValue}
                </span>
              )}
            </div>
            <div className="text-xs text-muted-foreground leading-snug mt-2">
              On any matching <code className="font-mono text-[11px]">{selectedScope.label.toLowerCase()}</code>, Stryda will{' '}
              <span className={`font-medium ${selectedAction?.decisionClass || ''}`}>{selectedAction?.label.toLowerCase() || '—'}</span>{' '}
              {selectedMeta?.configField && configValue
                ? `when ${selectedMeta.configField.key} ≥ ${selectedMeta.configField.unit || ''}${configValue}`
                : 'on every trigger'}.
            </div>
          </div>
        </div>
      ),
    },
  ];

  const current = steps[step];
  const isLast = step === steps.length - 1;

  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        if (!o) reset();
        onOpenChange(o);
      }}
    >
      <DialogContent className="max-w-xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <OctagonAlert size={16} className="text-primary" />
            New policy
          </DialogTitle>
          <DialogDescription>{current.subtitle}</DialogDescription>
        </DialogHeader>

        {/* step indicator */}
        <div className="flex items-center gap-1 mb-2">
          {steps.map((_, i) => (
            <div
              key={i}
              className={`h-1 flex-1 rounded-full transition-colors ${
                i < step ? 'bg-primary' : i === step ? 'bg-primary/60' : 'bg-muted'
              }`}
            />
          ))}
        </div>

        <div className="text-sm font-medium text-foreground mb-2">
          Step {step + 1} of {steps.length} · {current.title}
        </div>

        <div className="min-h-[200px]">{current.body}</div>

        <div className="flex items-center justify-between pt-4 border-t border-border mt-2">
          <button
            onClick={() => (step > 0 ? setStep(step - 1) : onOpenChange(false))}
            className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground px-3 py-1.5 rounded-md"
          >
            <ChevronLeft size={14} /> {step > 0 ? 'Back' : 'Cancel'}
          </button>
          {isLast ? (
            <button
              onClick={() => create.mutate()}
              disabled={create.isPending || !policyType || !enforcementAction}
              className="inline-flex items-center gap-1.5 text-sm font-medium px-4 py-2 rounded-md bg-primary text-primary-foreground hover:opacity-90 disabled:opacity-40 disabled:cursor-not-allowed"
            >
              <CheckCircle2 size={14} /> {create.isPending ? 'Creating…' : 'Create policy'}
            </button>
          ) : (
            <button
              onClick={() => setStep(step + 1)}
              disabled={!current.canAdvance()}
              className="inline-flex items-center gap-1.5 text-sm font-medium px-4 py-2 rounded-md bg-primary text-primary-foreground hover:opacity-90 disabled:opacity-40 disabled:cursor-not-allowed"
            >
              Next <ChevronRight size={14} />
            </button>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
