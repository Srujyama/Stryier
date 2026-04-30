import { useState, useCallback, useMemo, useEffect } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import {
  ChevronDown, ChevronRight, Save, ArrowLeft,
  CheckCircle2, Clock, XCircle, Lock, Info,
  AlertTriangle, Shield, Mail, MessageSquare, Phone,
  Globe, Database, FileText, CreditCard, Webhook,
  Send, Bot, Eye, Trash2, PenLine, RefreshCw,
  Megaphone, FormInput, Code2, Users,
} from 'lucide-react';
import { authedFetch as apiFetch } from '../lib/authedFetch';
import { toast } from '../hooks/useToast';
import { usePageTitle } from '../hooks/usePageTitle';
import { Card, CardContent } from '../components/ui/card';
import { Button } from '../components/ui/button';
import { Badge } from '../components/ui/badge';
import { Input } from '../components/ui/input';
import { Textarea } from '../components/ui/textarea';
import { Tooltip, TooltipTrigger, TooltipContent, TooltipProvider } from '../components/ui/tooltip';
import { cn } from '../lib/utils';

/* ════════════════════════════════════════════════════════════════
   Types
   ════════════════════════════════════════════════════════════════ */

type PermissionLevel = 'off' | 'auto' | 'approval' | 'blocked';

interface Permission {
  id: string;
  name: string;
  icon: React.ElementType;
  /** Which levels are selectable */
  allowed: PermissionLevel[];
  /** Current value */
  value: PermissionLevel;
  /** If locked, user cannot change */
  locked?: boolean;
  /** Reason shown in tooltip when locked or restricted */
  lockReason?: string;
  /** Notify contacts when approval required */
  notifyEmails?: string[];
}

interface PermissionSection {
  id: string;
  label: string;
  icon: React.ElementType;
  tint?: string;            // optional background tint for section
  permissions: Permission[];
}

/* ════════════════════════════════════════════════════════════════
   Default permission structure
   ════════════════════════════════════════════════════════════════ */

function defaultSections(): PermissionSection[] {
  return [
    {
      id: 'communications',
      label: 'Communications',
      icon: Mail,
      permissions: [
        { id: 'send_email', name: 'Send email', icon: Mail, allowed: ['off', 'auto', 'approval'], value: 'off' },
        { id: 'send_slack', name: 'Send Slack message', icon: MessageSquare, allowed: ['off', 'auto', 'approval'], value: 'off' },
        { id: 'send_sms', name: 'Send SMS', icon: Phone, allowed: ['off', 'approval'], value: 'off', lockReason: 'SMS cannot be auto-approved due to per-message costs and carrier regulations.' },
        { id: 'post_social', name: 'Post to social media', icon: Megaphone, allowed: ['off', 'approval'], value: 'off', lockReason: 'Public communications always require human review.' },
      ],
    },
    {
      id: 'data_actions',
      label: 'Data Actions',
      icon: Database,
      permissions: [
        { id: 'read_crm', name: 'Read CRM records', icon: Eye, allowed: ['off', 'auto'], value: 'off', lockReason: 'Read operations are always safe and do not require approval.' },
        { id: 'write_crm', name: 'Write CRM records', icon: PenLine, allowed: ['off', 'auto', 'approval'], value: 'off' },
        { id: 'delete_records', name: 'Delete records', icon: Trash2, allowed: ['blocked'], value: 'blocked', locked: true, lockReason: 'Destructive operations require the Compliance tier.' },
        { id: 'read_files', name: 'Read files', icon: Eye, allowed: ['off', 'auto'], value: 'off', lockReason: 'Read operations are always safe and do not require approval.' },
        { id: 'write_files', name: 'Write files', icon: FileText, allowed: ['off', 'auto', 'approval'], value: 'off' },
      ],
    },
    {
      id: 'financial',
      label: 'Financial Actions',
      icon: CreditCard,
      tint: 'amber',
      permissions: [
        { id: 'read_payment', name: 'Read payment data', icon: Eye, allowed: ['off', 'auto', 'approval'], value: 'off' },
        { id: 'initiate_payment', name: 'Initiate payment', icon: CreditCard, allowed: ['approval'], value: 'approval', locked: true, lockReason: 'Financial transactions always require human approval. This cannot be changed.' },
        { id: 'issue_refund', name: 'Issue refund', icon: RefreshCw, allowed: ['approval'], value: 'approval', locked: true, lockReason: 'Refunds always require human approval. This cannot be changed.' },
        { id: 'modify_subscription', name: 'Modify subscription', icon: CreditCard, allowed: ['approval'], value: 'approval', locked: true, lockReason: 'Subscription changes always require human approval. This cannot be changed.' },
      ],
    },
    {
      id: 'external',
      label: 'External Actions',
      icon: Globe,
      permissions: [
        { id: 'call_webhook', name: 'Call webhook', icon: Webhook, allowed: ['off', 'auto', 'approval'], value: 'off' },
        { id: 'submit_form', name: 'Submit form', icon: FormInput, allowed: ['off', 'auto', 'approval'], value: 'off' },
        { id: 'make_api_call', name: 'Make API call', icon: Code2, allowed: ['off', 'auto', 'approval'], value: 'off' },
      ],
    },
    {
      id: 'agent_self',
      label: 'Agent Self-Actions',
      icon: Bot,
      permissions: [
        { id: 'create_sub_agents', name: 'Create sub-agents', icon: Users, allowed: ['approval'], value: 'approval', locked: true, lockReason: 'Agent creation always requires human approval.' },
        { id: 'modify_own_scope', name: 'Modify own scope', icon: Shield, allowed: ['blocked'], value: 'blocked', locked: true, lockReason: 'An agent cannot modify its own authorization scope.' },
        { id: 'access_other_agents', name: "Access other agents' data", icon: Lock, allowed: ['blocked'], value: 'blocked', locked: true, lockReason: 'Cross-agent data access is permanently blocked for security.' },
      ],
    },
  ];
}

/* ════════════════════════════════════════════════════════════════
   Level helpers
   ════════════════════════════════════════════════════════════════ */

const LEVEL_META: Record<PermissionLevel, { label: string; color: string; bg: string; icon: React.ElementType }> = {
  off: { label: 'Off', color: 'text-zinc-400', bg: 'bg-zinc-500/15', icon: XCircle },
  auto: { label: 'Auto-Approve', color: 'text-emerald-400', bg: 'bg-emerald-500/15', icon: CheckCircle2 },
  approval: { label: 'Require Approval', color: 'text-amber-400', bg: 'bg-amber-500/15', icon: Clock },
  blocked: { label: 'Blocked', color: 'text-red-400', bg: 'bg-red-500/15', icon: Lock },
};

/* ════════════════════════════════════════════════════════════════
   PermissionToggle — three-way selector
   ════════════════════════════════════════════════════════════════ */

function PermissionToggle({
  permission,
  onChange,
}: {
  permission: Permission;
  onChange: (level: PermissionLevel) => void;
}) {
  const allLevels: PermissionLevel[] = ['off', 'auto', 'approval', 'blocked'];

  return (
    <div className="flex items-center gap-1">
      {allLevels.map((level) => {
        const meta = LEVEL_META[level];
        const isActive = permission.value === level;
        const isAllowed = permission.allowed.includes(level);
        const isLocked = permission.locked && isActive;

        if (!isAllowed && !isActive) return null;

        return (
          <button
            key={level}
            onClick={() => {
              if (!permission.locked && isAllowed) onChange(level);
            }}
            disabled={permission.locked || !isAllowed}
            className={cn(
              'px-2.5 py-1 rounded-md text-[11px] font-medium transition-all duration-150 flex items-center gap-1 border',
              isActive
                ? cn(meta.bg, meta.color, 'border-current/40 shadow-sm')
                : 'text-muted-foreground/50 border-transparent hover:text-muted-foreground hover:bg-muted/50',
              (permission.locked || !isAllowed) && 'cursor-not-allowed opacity-70',
            )}
          >
            {isLocked && <Lock size={10} className="shrink-0" />}
            {meta.label}
          </button>
        );
      })}
    </div>
  );
}

/* ════════════════════════════════════════════════════════════════
   PermissionRow
   ════════════════════════════════════════════════════════════════ */

function PermissionRow({
  permission,
  onChange,
  onNotifyChange,
}: {
  permission: Permission;
  onChange: (level: PermissionLevel) => void;
  onNotifyChange: (emails: string[]) => void;
}) {
  const Icon = permission.icon;
  const isBlocked = permission.value === 'blocked';
  const isFinancialLock = permission.locked && permission.value === 'approval';

  return (
    <div className="group">
      <div className={cn(
        'flex items-center justify-between py-3 px-4 rounded-lg transition-colors',
        'hover:bg-accent/30',
        isBlocked && 'opacity-70',
      )}>
        {/* Left: icon + name + tooltip */}
        <div className="flex items-center gap-3 min-w-0 flex-1">
          <div className={cn(
            'w-7 h-7 rounded-md flex items-center justify-center shrink-0',
            isBlocked ? 'bg-red-500/10' : isFinancialLock ? 'bg-amber-500/10' : 'bg-muted/60',
          )}>
            <Icon size={14} className={cn(
              isBlocked ? 'text-red-400' : isFinancialLock ? 'text-amber-400' : 'text-muted-foreground',
            )} />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-1.5">
              <span className={cn(
                'text-sm font-medium truncate',
                isBlocked ? 'text-red-400 line-through decoration-red-500/30' : 'text-foreground',
              )}>
                {permission.name}
              </span>
              {permission.lockReason && (
                <TooltipProvider delayDuration={200}>
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <button className="shrink-0">
                        <Info size={12} className="text-muted-foreground/40 hover:text-muted-foreground/70 transition-colors" />
                      </button>
                    </TooltipTrigger>
                    <TooltipContent side="top" className="max-w-[260px]">
                      <p>{permission.lockReason}</p>
                    </TooltipContent>
                  </Tooltip>
                </TooltipProvider>
              )}
            </div>
            {/* Warning text for permanently blocked */}
            {permission.id === 'modify_own_scope' && (
              <p className="text-[11px] text-red-400/80 mt-0.5">An agent cannot modify its own authorization scope.</p>
            )}
            {isFinancialLock && (
              <p className="text-[10px] text-amber-400/60 mt-0.5 uppercase tracking-wider font-medium">Always requires approval</p>
            )}
          </div>
        </div>

        {/* Right: toggle */}
        <PermissionToggle permission={permission} onChange={onChange} />
      </div>

      {/* Notify field when approval is selected */}
      {permission.value === 'approval' && !permission.locked && (
        <div className="ml-14 mr-4 mb-3 mt-1 animate-fade-in">
          <div className="flex items-center gap-2">
            <span className="text-[11px] text-muted-foreground shrink-0">Notify:</span>
            <Input
              placeholder="team@company.com"
              className="h-7 text-xs bg-muted/30 border-border/40"
              value={(permission.notifyEmails ?? []).join(', ')}
              onChange={(e) => {
                const emails = e.target.value.split(',').map(s => s.trim()).filter(Boolean);
                onNotifyChange(emails);
              }}
            />
          </div>
        </div>
      )}
    </div>
  );
}

/* ════════════════════════════════════════════════════════════════
   CollapsibleSection
   ════════════════════════════════════════════════════════════════ */

function CollapsibleSection({
  section,
  expanded,
  onToggle,
  onPermissionChange,
  onNotifyChange,
}: {
  section: PermissionSection;
  expanded: boolean;
  onToggle: () => void;
  onPermissionChange: (permId: string, level: PermissionLevel) => void;
  onNotifyChange: (permId: string, emails: string[]) => void;
}) {
  const Icon = section.icon;
  const activeCount = section.permissions.filter(p => !p.locked && p.value !== 'off').length;

  return (
    <div className={cn(
      'rounded-xl border border-border/60 overflow-hidden transition-colors',
      section.tint === 'amber' && 'bg-amber-500/[0.03] border-amber-500/20',
    )}>
      {/* Section header */}
      <button
        onClick={onToggle}
        className={cn(
          'w-full flex items-center justify-between px-5 py-3.5 text-left transition-colors',
          'hover:bg-accent/30',
        )}
      >
        <div className="flex items-center gap-3">
          <div className={cn(
            'w-8 h-8 rounded-lg flex items-center justify-center',
            section.tint === 'amber' ? 'bg-amber-500/10' : 'bg-muted/60',
          )}>
            <Icon size={16} className={cn(
              section.tint === 'amber' ? 'text-amber-400' : 'text-muted-foreground',
            )} />
          </div>
          <div className="flex items-center gap-2">
            <span className="text-sm font-semibold text-foreground">{section.label}</span>
            {section.tint === 'amber' && (
              <Badge variant="outline" className="text-[9px] px-1.5 py-0 h-4 border-amber-500/30 text-amber-400/80 uppercase tracking-wider">
                Sensitive
              </Badge>
            )}
          </div>
        </div>
        <div className="flex items-center gap-2">
          {activeCount > 0 && (
            <Badge variant="secondary" className="text-[10px] px-2 py-0.5 rounded-full">
              {activeCount} active
            </Badge>
          )}
          {expanded
            ? <ChevronDown size={16} className="text-muted-foreground/50" />
            : <ChevronRight size={16} className="text-muted-foreground/50" />
          }
        </div>
      </button>

      {/* Permission rows */}
      {expanded && (
        <div className="border-t border-border/40 py-1 animate-fade-in">
          {section.permissions.map((perm) => (
            <PermissionRow
              key={perm.id}
              permission={perm}
              onChange={(level) => onPermissionChange(perm.id, level)}
              onNotifyChange={(emails) => onNotifyChange(perm.id, emails)}
            />
          ))}
        </div>
      )}
    </div>
  );
}

/* ════════════════════════════════════════════════════════════════
   CustomRulesSection — surfaces rules from import/generation that
   don't match any template `perm.id` so the user can actually edit
   them. Without this, the editor silently drops imported scope
   rules on first open and overwrites them on save (the scope-edit
   regression flagged in the 2026-04-29 screenshot).
   ════════════════════════════════════════════════════════════════ */

type CustomRule = { action_type: string; permission: string; cost_limit?: number };

function CustomRulesSection({
  rules,
  onChange,
}: {
  rules: CustomRule[];
  onChange: (next: CustomRule[]) => void;
}) {
  const updateAt = (idx: number, patch: Partial<CustomRule>) => {
    onChange(rules.map((r, i) => (i === idx ? { ...r, ...patch } : r)));
  };
  const removeAt = (idx: number) => {
    onChange(rules.filter((_, i) => i !== idx));
  };

  return (
    <div className="rounded-xl border border-violet-500/30 bg-violet-500/[0.03] overflow-hidden">
      <div className="px-5 py-3.5 border-b border-violet-500/20 flex items-center gap-3">
        <div className="w-8 h-8 rounded-lg flex items-center justify-center bg-violet-500/15">
          <Shield size={16} className="text-violet-400" />
        </div>
        <div className="flex-1">
          <div className="flex items-center gap-2">
            <span className="text-sm font-semibold text-foreground">Custom rules</span>
            <Badge variant="outline" className="text-[9px] px-1.5 py-0 h-4 border-violet-500/30 text-violet-400/80 uppercase tracking-wider">
              From import
            </Badge>
          </div>
          <p className="text-[11px] text-muted-foreground/70 mt-0.5">
            Action patterns specific to this agent — preserved as-is so the imported rule semantics survive editing.
          </p>
        </div>
      </div>
      <div className="divide-y divide-border/40">
        {rules.map((r, i) => (
          <div key={`${r.action_type}-${i}`} className="flex items-center gap-3 px-4 py-3">
            <Input
              value={r.action_type}
              onChange={(e) => updateAt(i, { action_type: e.target.value })}
              className="h-8 text-xs font-mono bg-muted/30 flex-1 min-w-0"
              placeholder="action_type pattern (e.g. payment_refund, delete_*)"
            />
            <select
              value={r.permission}
              onChange={(e) => updateAt(i, { permission: e.target.value })}
              className="h-8 text-xs rounded-md border border-border/60 bg-muted/30 px-2"
            >
              <option value="auto_approve">auto_approve</option>
              <option value="require_approval">require_approval</option>
              <option value="deny">deny</option>
            </select>
            <Input
              type="number"
              step="0.01"
              min={0}
              value={r.cost_limit ?? ''}
              onChange={(e) => {
                const v = e.target.value;
                updateAt(i, { cost_limit: v === '' ? undefined : Number(v) });
              }}
              className="h-8 text-xs bg-muted/30 w-24"
              placeholder="cost cap"
            />
            <button
              onClick={() => removeAt(i)}
              className="p-1.5 rounded hover:bg-red-500/10 text-muted-foreground hover:text-red-400 transition-colors"
              aria-label="Remove rule"
            >
              <Trash2 size={14} />
            </button>
          </div>
        ))}
        <div className="px-4 py-2.5">
          <button
            onClick={() =>
              onChange([...rules, { action_type: '', permission: 'require_approval' }])
            }
            className="text-[11px] text-violet-400 hover:text-violet-300 transition-colors"
          >
            + Add custom rule
          </button>
        </div>
      </div>
    </div>
  );
}

/* ════════════════════════════════════════════════════════════════
   LivePreview — right column
   ════════════════════════════════════════════════════════════════ */

function LivePreview({
  scopeName,
  sections,
}: {
  scopeName: string;
  sections: PermissionSection[];
}) {
  const allPerms = sections.flatMap(s => s.permissions);
  const autoApproved = allPerms.filter(p => p.value === 'auto');
  const requireApproval = allPerms.filter(p => p.value === 'approval');
  const blocked = allPerms.filter(p => p.value === 'blocked');

  // Estimate escalations: each approval perm contributes ~8 per 100 runs
  const escalationEstimate = requireApproval.length * 8;

  return (
    <div className="sticky top-6">
      <Card className="rounded-xl border border-border/60 overflow-hidden">
        <div className="px-6 py-4 border-b border-border/40 bg-muted/20">
          <h3 className="text-sm font-semibold text-foreground truncate">
            {scopeName || 'New Scope'}
          </h3>
          <p className="text-[11px] text-muted-foreground mt-0.5">Live preview</p>
        </div>

        <CardContent className="p-5 space-y-5">
          {/* Auto-approved */}
          <div>
            <div className="flex items-center gap-2 mb-2">
              <div className="w-5 h-5 rounded-full bg-emerald-500/15 flex items-center justify-center">
                <CheckCircle2 size={11} className="text-emerald-400" />
              </div>
              <span className="text-xs font-semibold text-emerald-400 uppercase tracking-wider">Authorized Automatically</span>
            </div>
            {autoApproved.length === 0 ? (
              <p className="text-[11px] text-muted-foreground/50 ml-7">None</p>
            ) : (
              <ul className="space-y-1 ml-7">
                {autoApproved.map(p => (
                  <li key={p.id} className="flex items-center gap-2 text-xs text-foreground/80">
                    <CheckCircle2 size={10} className="text-emerald-500 shrink-0" />
                    {p.name}
                  </li>
                ))}
              </ul>
            )}
          </div>

          {/* Require approval */}
          <div>
            <div className="flex items-center gap-2 mb-2">
              <div className="w-5 h-5 rounded-full bg-amber-500/15 flex items-center justify-center">
                <Clock size={11} className="text-amber-400" />
              </div>
              <span className="text-xs font-semibold text-amber-400 uppercase tracking-wider">Requires Human Approval</span>
            </div>
            {requireApproval.length === 0 ? (
              <p className="text-[11px] text-muted-foreground/50 ml-7">None</p>
            ) : (
              <ul className="space-y-1 ml-7">
                {requireApproval.map(p => (
                  <li key={p.id} className="flex items-center gap-2 text-xs text-foreground/80">
                    <Clock size={10} className="text-amber-500 shrink-0" />
                    {p.name}
                    {p.locked && <Lock size={8} className="text-amber-500/50" />}
                  </li>
                ))}
              </ul>
            )}
          </div>

          {/* Blocked */}
          <div>
            <div className="flex items-center gap-2 mb-2">
              <div className="w-5 h-5 rounded-full bg-red-500/15 flex items-center justify-center">
                <XCircle size={11} className="text-red-400" />
              </div>
              <span className="text-xs font-semibold text-red-400 uppercase tracking-wider">Permanently Blocked</span>
            </div>
            {blocked.length === 0 ? (
              <p className="text-[11px] text-muted-foreground/50 ml-7">None</p>
            ) : (
              <ul className="space-y-1 ml-7">
                {blocked.map(p => (
                  <li key={p.id} className="flex items-center gap-2 text-xs text-red-400/80">
                    <XCircle size={10} className="text-red-500 shrink-0" />
                    {p.name}
                  </li>
                ))}
              </ul>
            )}
          </div>

          {/* Stats */}
          <div className="pt-3 border-t border-border/40">
            <div className="flex items-center justify-between">
              <span className="text-[11px] text-muted-foreground">Est. escalations per 100 runs</span>
              <span className={cn(
                'text-sm font-semibold',
                escalationEstimate > 50 ? 'text-red-400' :
                escalationEstimate > 20 ? 'text-amber-400' :
                'text-emerald-400',
              )}>
                ~{escalationEstimate}
              </span>
            </div>
            <div className="mt-2">
              <div className="h-1.5 bg-muted/40 rounded-full overflow-hidden">
                <div
                  className={cn(
                    'h-full rounded-full transition-all duration-500',
                    escalationEstimate > 50 ? 'bg-red-500' :
                    escalationEstimate > 20 ? 'bg-amber-500' :
                    'bg-emerald-500',
                  )}
                  style={{ width: `${Math.min(escalationEstimate, 100)}%` }}
                />
              </div>
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Summary stats below card */}
      <div className="mt-4 grid grid-cols-3 gap-2">
        <div className="text-center p-2 rounded-lg bg-emerald-500/5 border border-emerald-500/10">
          <p className="text-lg font-semibold text-emerald-400">{autoApproved.length}</p>
          <p className="text-[10px] text-emerald-400/60 uppercase tracking-wider">Auto</p>
        </div>
        <div className="text-center p-2 rounded-lg bg-amber-500/5 border border-amber-500/10">
          <p className="text-lg font-semibold text-amber-400">{requireApproval.length}</p>
          <p className="text-[10px] text-amber-400/60 uppercase tracking-wider">Review</p>
        </div>
        <div className="text-center p-2 rounded-lg bg-red-500/5 border border-red-500/10">
          <p className="text-lg font-semibold text-red-400">{blocked.length}</p>
          <p className="text-[10px] text-red-400/60 uppercase tracking-wider">Blocked</p>
        </div>
      </div>
    </div>
  );
}

/* ════════════════════════════════════════════════════════════════
   ScopeBuilderPage
   ════════════════════════════════════════════════════════════════ */

export default function ScopeBuilderPage() {
  usePageTitle('Scope Builder');
  const { id } = useParams<{ id?: string }>();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const isEditing = Boolean(id);

  // Onboarding passes ?agent=<id> so the newly-created scope is bound
  // to that specific agent on save. Without this the user had no way
  // to say "this scope is for that agent" — the Next-steps link said
  // "define a scope for this agent" but the ScopeBuilder had no
  // selector.
  const agentToBind = searchParams.get('agent') || null;

  const [scopeName, setScopeName] = useState('');
  const [description, setDescription] = useState('');
  const [sections, setSections] = useState<PermissionSection[]>(defaultSections);
  const [expandedSections, setExpandedSections] = useState<Set<string>>(
    new Set(['communications']),
  );
  const [saving, setSaving] = useState(false);
  const [loading, setLoading] = useState(false);
  // Per-agent scope binding. NULL = user-wide; otherwise pins this scope
  // to that agent (the engine will prefer it for actions from agent_id).
  // Initialised from the ?agent= query param for the new-scope flow and
  // hydrated from the saved row on edit.
  const [boundAgentId, setBoundAgentId] = useState<string | null>(null);
  // Rules from the saved scope that don't match any template `perm.id`.
  // Imported / generated scopes (e.g. /scopes/import) emit action_types
  // like "payment_refund", "crm_write", "delete_*" that aren't in
  // defaultSections(). Pre-fix, the editor silently dropped them on
  // load and overwrote them on save. Now we render them as a separate
  // "Custom rules" section and preserve them through save.
  const [customRules, setCustomRules] = useState<CustomRule[]>([]);

  /* ── Seed agent binding from ?agent= for new scopes ── */
  useEffect(() => {
    if (isEditing) return;
    if (agentToBind) setBoundAgentId(agentToBind);
  }, [agentToBind, isEditing]);

  /* ── Load existing scope ── */
  useEffect(() => {
    if (!id) return;
    setLoading(true);
    apiFetch<{
      scope?: {
        name?: string;
        description?: string;
        agent_id?: string | null;
        rules?: { action_type: string; permission: string; cost_limit?: number }[];
      };
    }>(`/api/governance/scopes/${id}`)
      .then((data) => {
        const scope = data?.scope;
        if (!scope) return;
        setScopeName(scope.name ?? '');
        setDescription(scope.description ?? '');
        setBoundAgentId(scope.agent_id ?? null);
        const rules = Array.isArray(scope.rules) ? scope.rules : [];

        // Bucket the saved rules into (a) ones that match a template
        // perm.id — those drive the toggles — and (b) leftovers that
        // are real authoritative rules from import/generation. The
        // leftovers go into customRules so the editor surfaces them
        // and the save path preserves them. Without this split, an
        // imported scope's unique rules disappear the first time the
        // user opens "Edit scope" (the screenshot bug).
        const allTemplatePermIds = new Set<string>();
        for (const section of defaultSections()) {
          for (const perm of section.permissions) allTemplatePermIds.add(perm.id);
        }
        const byAction = new Map<string, string>();
        const leftover: CustomRule[] = [];
        for (const r of rules) {
          if (allTemplatePermIds.has(r.action_type)) {
            byAction.set(r.action_type, r.permission);
          } else {
            leftover.push({
              action_type: r.action_type,
              permission: r.permission,
              cost_limit: r.cost_limit,
            });
          }
        }
        setCustomRules(leftover);

        setSections((prev) =>
          prev.map((section) => ({
            ...section,
            permissions: section.permissions.map((perm) => {
              if (perm.locked) return perm;
              const remote = byAction.get(perm.id);
              if (!remote) return { ...perm, value: 'off' };
              const level: PermissionLevel =
                remote === 'auto_approve' ? 'auto' :
                remote === 'require_approval' ? 'approval' :
                remote === 'deny' ? 'blocked' :
                'off';
              return { ...perm, value: perm.allowed.includes(level) ? level : perm.value };
            }),
          })),
        );
      })
      .catch((e) => {
        toast({ title: 'Failed to load scope', description: (e as Error).message, variant: 'destructive' });
      })
      .finally(() => setLoading(false));
  }, [id]);

  /* ── Handlers ── */

  const toggleSection = useCallback((sectionId: string) => {
    setExpandedSections((prev) => {
      const next = new Set(prev);
      if (next.has(sectionId)) next.delete(sectionId);
      else next.add(sectionId);
      return next;
    });
  }, []);

  const handlePermissionChange = useCallback((sectionId: string, permId: string, level: PermissionLevel) => {
    setSections((prev) =>
      prev.map((section) => {
        if (section.id !== sectionId) return section;
        return {
          ...section,
          permissions: section.permissions.map((perm) => {
            if (perm.id !== permId) return perm;
            return { ...perm, value: level };
          }),
        };
      }),
    );
  }, []);

  const handleNotifyChange = useCallback((sectionId: string, permId: string, emails: string[]) => {
    setSections((prev) =>
      prev.map((section) => {
        if (section.id !== sectionId) return section;
        return {
          ...section,
          permissions: section.permissions.map((perm) => {
            if (perm.id !== permId) return perm;
            return { ...perm, notifyEmails: emails };
          }),
        };
      }),
    );
  }, []);

  const handleSave = useCallback(async () => {
    setSaving(true);
    try {
      // Convert UI permission toggles to API rules format
      const rules: { action_type: string; permission: string; cost_limit?: number }[] = [];
      for (const section of sections) {
        for (const perm of section.permissions) {
          if (perm.value === 'off') continue; // Skip disabled permissions
          const permission = perm.value === 'auto' ? 'auto_approve'
            : perm.value === 'approval' ? 'require_approval'
            : 'deny';
          rules.push({
            action_type: perm.id,
            permission,
          });
        }
      }

      // Carry over imported/generated custom rules whose action_types
      // don't appear in the template. Without this, editing a scope
      // produced by /scopes/import wipes its unique rules on save —
      // which is the exact behaviour the screenshot bug reported.
      for (const cr of customRules) {
        rules.push({
          action_type: cr.action_type,
          permission: cr.permission,
          ...(cr.cost_limit !== undefined ? { cost_limit: cr.cost_limit } : {}),
        });
      }

      // Add default deny rules for locked permissions — only when the
      // scope (template + custom) doesn't already cover them. Imported
      // scopes routinely include their own delete_* / modify_own_scope
      // patterns; auto-injecting duplicates here clobbers the imported
      // rule order or stomps a stricter cost_limit.
      const haveDeletePattern = rules.some(r =>
        r.action_type === 'delete_records' || r.action_type.startsWith('delete_')
      );
      if (!haveDeletePattern) {
        rules.push({ action_type: 'delete_*', permission: 'deny' });
      }
      if (!rules.find(r => r.action_type === 'modify_own_scope')) {
        rules.push({ action_type: 'modify_own_scope', permission: 'deny' });
      }

      const body = JSON.stringify({
        name: scopeName,
        description,
        // Send `agent_id` explicitly (including when null) so update_scope's
        // unset-semantics path treats it as an authoritative value. Never
        // omitting the key keeps the front- and backend wire shape obvious
        // when triaging "why didn't my binding stick?" reports.
        agent_id: boundAgentId,
        rules,
        cost_caps: { per_run: 5.0, daily: 50.0, monthly: 500.0 },
      });

      if (isEditing) {
        await apiFetch(`/api/governance/scopes/${id}`, { method: 'PUT', body });
      } else {
        await apiFetch('/api/governance/scopes', { method: 'POST', body });
      }

      toast({ title: isEditing ? 'Scope updated' : 'Scope created', description: scopeName, variant: 'success' });
      navigate('/dashboard');
    } catch (e) {
      toast({ title: 'Failed to save scope', description: (e as Error).message, variant: 'destructive' });
    } finally {
      setSaving(false);
    }
  }, [sections, customRules, scopeName, description, boundAgentId, id, isEditing, navigate]);

  /* ── Computed: has changes ── */
  const hasName = scopeName.trim().length > 0;

  if (loading) {
    return (
      <div className="p-4 sm:p-6 lg:p-12 max-w-7xl mx-auto">
        <div className="space-y-4">
          <div className="w-64 h-8 rounded-lg bg-muted animate-pulse" />
          <div className="w-96 h-5 rounded-md bg-muted animate-pulse" />
          <div className="grid grid-cols-1 lg:grid-cols-5 gap-8 mt-8">
            <div className="lg:col-span-3 space-y-4">
              {[0, 1, 2, 3, 4].map(i => (
                <div key={i} className="h-16 bg-muted rounded-xl animate-pulse" />
              ))}
            </div>
            <div className="lg:col-span-2">
              <div className="h-96 bg-muted rounded-xl animate-pulse" />
            </div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <TooltipProvider delayDuration={200}>
      <div className="p-4 sm:p-6 lg:p-12 max-w-7xl mx-auto animate-fade-in">
        {/* ── Header ── */}
        <div className="mb-8">
          <button
            onClick={() => navigate(-1)}
            className="flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground transition-colors mb-4"
          >
            <ArrowLeft size={14} /> Back
          </button>

          <div className="flex items-start justify-between gap-4">
            <div className="flex-1 max-w-xl space-y-3">
              {/* Per-agent binding indicator. The engine resolves an
                  agent-pinned scope before falling back to the user-wide
                  default, so this label is the load-bearing signal a
                  user needs to know "this scope only applies to that
                  agent". Clearing the binding makes the scope user-wide.
              */}
              {boundAgentId && (
                <div className="flex items-start gap-2 rounded-md border border-violet-500/30 bg-violet-500/5 px-3 py-2 text-xs">
                  <Shield size={12} className="text-violet-400 mt-0.5 shrink-0" />
                  <div className="flex-1">
                    <div className="text-foreground font-medium">
                      Scope pinned to agent{' '}
                      <span className="font-mono">{boundAgentId}</span>
                    </div>
                    <div className="text-muted-foreground mt-0.5">
                      Only check_action calls from this agent will resolve to this scope. Clear the binding to make it user-wide.
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setBoundAgentId(null)}
                    className="text-[11px] text-violet-400/80 hover:text-violet-300 underline underline-offset-2"
                  >
                    Clear
                  </button>
                </div>
              )}
              <div>
                <label htmlFor="scope-name" className="text-[11px] text-muted-foreground uppercase tracking-wider font-medium mb-1.5 block">
                  Scope Name
                </label>
                <Input
                  id="scope-name"
                  value={scopeName}
                  onChange={(e) => setScopeName(e.target.value)}
                  placeholder="e.g. Customer Support Agent Scope"
                  className="text-lg font-semibold h-11 bg-muted/20"
                />
              </div>
              <div>
                <label htmlFor="scope-desc" className="text-[11px] text-muted-foreground uppercase tracking-wider font-medium mb-1.5 block">
                  Description
                </label>
                <Textarea
                  id="scope-desc"
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="Describe what this scope authorizes..."
                  rows={2}
                  className="bg-muted/20"
                />
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0 pt-6">
              <Badge variant="secondary" className="gap-1 text-[10px]">
                <Shield size={10} /> Governance Scope
              </Badge>
            </div>
          </div>
        </div>

        {/* ── Two-column layout ── */}
        <div className="grid grid-cols-1 lg:grid-cols-5 gap-8">

          {/* ── Left: Permission builder (3/5 ~ 60%) ── */}
          <div className="lg:col-span-3 space-y-3">
            {sections.map((section, i) => (
              <div key={section.id} className="animate-fade-in-up" style={{ animationDelay: `${i * 60}ms` }}>
                <CollapsibleSection
                  section={section}
                  expanded={expandedSections.has(section.id)}
                  onToggle={() => toggleSection(section.id)}
                  onPermissionChange={(permId, level) => handlePermissionChange(section.id, permId, level)}
                  onNotifyChange={(permId, emails) => handleNotifyChange(section.id, permId, emails)}
                />
              </div>
            ))}

            {customRules.length > 0 && (
              <CustomRulesSection
                rules={customRules}
                onChange={setCustomRules}
              />
            )}

            {/* Save bar */}
            <div className="sticky bottom-0 pt-4 pb-2 bg-gradient-to-t from-background via-background to-transparent">
              <div className="flex items-center justify-between p-4 rounded-xl border border-border/60 bg-card/80 backdrop-blur-sm">
                <div className="flex items-center gap-2 text-sm text-muted-foreground">
                  <AlertTriangle size={14} className="text-amber-400" />
                  <span>
                    {hasName
                      ? `Scope "${scopeName}" ready to save`
                      : 'Enter a scope name to save'}
                  </span>
                </div>
                <Button
                  onClick={handleSave}
                  disabled={!hasName || saving}
                  className="gap-2"
                >
                  <Save size={14} />
                  {saving ? 'Saving...' : isEditing ? 'Update Scope' : 'Create Scope'}
                </Button>
              </div>
            </div>
          </div>

          {/* ── Right: Live preview (2/5 ~ 40%) ── */}
          <div className="lg:col-span-2">
            <LivePreview scopeName={scopeName} sections={sections} />
          </div>
        </div>
      </div>
    </TooltipProvider>
  );
}
