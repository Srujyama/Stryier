import { useState, useCallback, useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  ArrowRight, ArrowLeft, ChevronRight, Check,
  Building2, Sparkles, Bot, Users, Rocket,
  Zap, Workflow, Brain, Code2, HelpCircle, X,
} from 'lucide-react';
import { authedFetch as apiFetch } from '../../lib/authedFetch';
import { Button } from '../ui/button';
import { Input } from '../ui/input';
import { Card } from '../ui/card';
import { cn } from '../../lib/utils';

/* ════════════════════════════════════════════════════════════════
   Constants
   ════════════════════════════════════════════════════════════════ */

const INDUSTRIES = [
  'Agency',
  'Fintech',
  'Legal',
  'Healthcare',
  'Real Estate',
  'Enterprise',
  'Other',
] as const;

interface ToolOption {
  id: string;
  name: string;
  icon: React.ElementType;
  color: string;
  bg: string;
}

const TOOLS: ToolOption[] = [
  { id: 'zapier', name: 'Zapier', icon: Zap, color: 'text-orange-400', bg: 'bg-orange-500/10' },
  { id: 'n8n', name: 'n8n', icon: Workflow, color: 'text-emerald-400', bg: 'bg-emerald-500/10' },
  { id: 'make', name: 'Make', icon: Workflow, color: 'text-violet-400', bg: 'bg-violet-500/10' },
  { id: 'claude', name: 'Claude / Anthropic', icon: Brain, color: 'text-amber-400', bg: 'bg-amber-500/10' },
  { id: 'custom_api', name: 'Custom API', icon: Code2, color: 'text-blue-400', bg: 'bg-blue-500/10' },
  { id: 'none', name: 'None yet', icon: HelpCircle, color: 'text-zinc-400', bg: 'bg-zinc-500/10' },
];

const TEAM_SIZES = [
  { id: 'solo', label: 'Just me', icon: Users, sub: 'Solo operator' },
  { id: 'small', label: '2\u20135', icon: Users, sub: 'Small team' },
  { id: 'medium', label: '6\u201320', icon: Users, sub: 'Growing team' },
  { id: 'large', label: '20+', icon: Users, sub: 'Enterprise' },
] as const;

const TOTAL_STEPS = 5;

/* ════════════════════════════════════════════════════════════════
   Progress dots
   ════════════════════════════════════════════════════════════════ */

function ProgressDots({ current, total }: { current: number; total: number }) {
  return (
    <div className="flex items-center gap-2">
      {Array.from({ length: total }).map((_, i) => (
        <div
          key={i}
          className={cn(
            'h-2 rounded-full transition-all duration-300',
            i === current
              ? 'w-8 bg-violet-500'
              : i < current
                ? 'w-2 bg-violet-500/40'
                : 'w-2 bg-zinc-700',
          )}
        />
      ))}
    </div>
  );
}

/* ════════════════════════════════════════════════════════════════
   Step 1: Welcome
   ════════════════════════════════════════════════════════════════ */

function StepWelcome({
  companyName,
  industry,
  onCompanyChange,
  onIndustryChange,
}: {
  companyName: string;
  industry: string;
  onCompanyChange: (v: string) => void;
  onIndustryChange: (v: string) => void;
}) {
  return (
    <div className="max-w-md mx-auto text-center animate-fade-in">
      <div className="w-16 h-16 rounded-2xl bg-gradient-to-br from-violet-500/20 to-blue-500/20 flex items-center justify-center mx-auto mb-6">
        <Sparkles size={28} className="text-violet-400" />
      </div>
      <h2 className="text-2xl font-semibold text-foreground mb-2">
        Welcome to Stryda
      </h2>
      <p className="text-sm text-muted-foreground mb-8">
        Let's set up your governance workspace. This takes about 2 minutes.
      </p>

      <div className="space-y-4 text-left">
        <div>
          <label htmlFor="company-name" className="text-[11px] text-muted-foreground uppercase tracking-wider font-medium mb-1.5 block">
            Company Name
          </label>
          <Input
            id="company-name"
            value={companyName}
            onChange={(e) => onCompanyChange(e.target.value)}
            placeholder="Acme Corp"
            className="h-11 bg-muted/20"
            autoFocus
          />
        </div>

        <div>
          <label htmlFor="industry" className="text-[11px] text-muted-foreground uppercase tracking-wider font-medium mb-1.5 block">
            Industry
          </label>
          <select
            id="industry"
            value={industry}
            onChange={(e) => onIndustryChange(e.target.value)}
            className="flex h-11 w-full rounded-lg border border-input bg-transparent px-3 py-2 text-sm text-foreground shadow-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <option value="" className="bg-card text-muted-foreground">Select industry...</option>
            {INDUSTRIES.map((ind) => (
              <option key={ind} value={ind} className="bg-card text-foreground">{ind}</option>
            ))}
          </select>
        </div>
      </div>
    </div>
  );
}

/* ════════════════════════════════════════════════════════════════
   Step 2: Your Stack
   ════════════════════════════════════════════════════════════════ */

function StepStack({
  selected,
  onToggle,
}: {
  selected: Set<string>;
  onToggle: (id: string) => void;
}) {
  return (
    <div className="max-w-lg mx-auto text-center animate-fade-in">
      <div className="w-16 h-16 rounded-2xl bg-gradient-to-br from-blue-500/20 to-emerald-500/20 flex items-center justify-center mx-auto mb-6">
        <Zap size={28} className="text-blue-400" />
      </div>
      <h2 className="text-2xl font-semibold text-foreground mb-2">
        Your Stack
      </h2>
      <p className="text-sm text-muted-foreground mb-8">
        What automation tools are you running? Select all that apply.
      </p>

      <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
        {TOOLS.map((tool) => {
          const isSelected = selected.has(tool.id);
          const Icon = tool.icon;
          return (
            <button
              key={tool.id}
              onClick={() => onToggle(tool.id)}
              className={cn(
                'relative flex flex-col items-center gap-2 p-4 rounded-xl border-2 transition-all duration-200',
                isSelected
                  ? 'border-violet-500 bg-violet-500/5 ring-1 ring-violet-500/20'
                  : 'border-border/60 hover:border-border hover:bg-accent/30',
              )}
            >
              {isSelected && (
                <div className="absolute top-2 right-2">
                  <div className="w-5 h-5 rounded-full bg-violet-500 flex items-center justify-center">
                    <Check size={12} className="text-white" />
                  </div>
                </div>
              )}
              <div className={cn('w-10 h-10 rounded-xl flex items-center justify-center', tool.bg)}>
                <Icon size={20} className={tool.color} />
              </div>
              <span className="text-sm font-medium text-foreground">{tool.name}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

/* ════════════════════════════════════════════════════════════════
   Step 3: First Agent
   ════════════════════════════════════════════════════════════════ */

function StepFirstAgent({
  agentName,
  sourceType,
  onAgentNameChange,
}: {
  agentName: string;
  sourceType: string;
  onAgentNameChange: (v: string) => void;
}) {
  return (
    <div className="max-w-md mx-auto text-center animate-fade-in">
      <div className="w-16 h-16 rounded-2xl bg-gradient-to-br from-emerald-500/20 to-amber-500/20 flex items-center justify-center mx-auto mb-6">
        <Bot size={28} className="text-emerald-400" />
      </div>
      <h2 className="text-2xl font-semibold text-foreground mb-2">
        Register Your First Agent
      </h2>
      <p className="text-sm text-muted-foreground mb-8">
        Let's register your first AI agent. We'll apply a standard governance scope automatically.
      </p>

      <div className="space-y-4 text-left">
        <div>
          <label htmlFor="agent-name" className="text-[11px] text-muted-foreground uppercase tracking-wider font-medium mb-1.5 block">
            Agent Name
          </label>
          <Input
            id="agent-name"
            value={agentName}
            onChange={(e) => onAgentNameChange(e.target.value)}
            placeholder="Lead Qualification Agent"
            className="h-11 bg-muted/20"
          />
        </div>

        {sourceType && (
          <div className="flex items-center gap-2 p-3 rounded-lg bg-muted/20 border border-border/40">
            <div className="w-6 h-6 rounded-md bg-violet-500/10 flex items-center justify-center">
              <Zap size={12} className="text-violet-400" />
            </div>
            <div className="text-left">
              <p className="text-xs text-muted-foreground">Source type</p>
              <p className="text-sm font-medium text-foreground capitalize">{sourceType.replace('_', ' ')}</p>
            </div>
          </div>
        )}

        <div className="p-3 rounded-lg bg-emerald-500/5 border border-emerald-500/15 text-left">
          <p className="text-xs text-emerald-400">
            A standard governance scope will be applied to this agent. You can customize it later in the Scope Builder.
          </p>
        </div>
      </div>
    </div>
  );
}

/* ════════════════════════════════════════════════════════════════
   Step 4: Team Size
   ════════════════════════════════════════════════════════════════ */

function StepTeam({
  teamSize,
  inviteEmail,
  onTeamSizeChange,
  onInviteEmailChange,
}: {
  teamSize: string;
  inviteEmail: string;
  onTeamSizeChange: (v: string) => void;
  onInviteEmailChange: (v: string) => void;
}) {
  return (
    <div className="max-w-md mx-auto text-center animate-fade-in">
      <div className="w-16 h-16 rounded-2xl bg-gradient-to-br from-amber-500/20 to-rose-500/20 flex items-center justify-center mx-auto mb-6">
        <Users size={28} className="text-amber-400" />
      </div>
      <h2 className="text-2xl font-semibold text-foreground mb-2">
        Your Team
      </h2>
      <p className="text-sm text-muted-foreground mb-8">
        How large is your team? This helps us configure approval workflows.
      </p>

      <div className="grid grid-cols-2 gap-3 mb-6">
        {TEAM_SIZES.map((size) => {
          const isSelected = teamSize === size.id;
          return (
            <button
              key={size.id}
              onClick={() => onTeamSizeChange(size.id)}
              className={cn(
                'flex flex-col items-center gap-1.5 p-4 rounded-xl border-2 transition-all duration-200',
                isSelected
                  ? 'border-violet-500 bg-violet-500/5 ring-1 ring-violet-500/20'
                  : 'border-border/60 hover:border-border hover:bg-accent/30',
              )}
            >
              <span className="text-lg font-semibold text-foreground">{size.label}</span>
              <span className="text-[11px] text-muted-foreground">{size.sub}</span>
            </button>
          );
        })}
      </div>

      <div className="text-left">
        <label htmlFor="invite-email" className="text-[11px] text-muted-foreground uppercase tracking-wider font-medium mb-1.5 block">
          Invite a teammate (optional)
        </label>
        <Input
          id="invite-email"
          type="email"
          value={inviteEmail}
          onChange={(e) => onInviteEmailChange(e.target.value)}
          placeholder="colleague@company.com"
          className="h-10 bg-muted/20"
        />
      </div>
    </div>
  );
}

/* ════════════════════════════════════════════════════════════════
   Step 5: Done
   ════════════════════════════════════════════════════════════════ */

function StepDone({
  companyName,
  agentName,
}: {
  companyName: string;
  agentName: string;
}) {
  return (
    <div className="max-w-md mx-auto text-center animate-fade-in">
      <div className="w-20 h-20 rounded-2xl bg-gradient-to-br from-emerald-500/20 to-violet-500/20 flex items-center justify-center mx-auto mb-6">
        <Rocket size={36} className="text-emerald-400" />
      </div>
      <h2 className="text-2xl font-semibold text-foreground mb-2">
        Your workspace is ready
      </h2>
      <p className="text-sm text-muted-foreground mb-8">
        Everything is set up. You can start governing your AI agents.
      </p>

      <Card className="p-5 rounded-xl border border-border/60 text-left space-y-3 bg-card">
        <div className="flex items-center justify-between">
          <span className="text-xs text-muted-foreground">Company</span>
          <span className="text-sm font-medium text-foreground">{companyName || '\u2014'}</span>
        </div>
        <div className="h-px bg-border/40" />
        <div className="flex items-center justify-between">
          <span className="text-xs text-muted-foreground">First Agent</span>
          <span className="text-sm font-medium text-foreground">{agentName || '\u2014'}</span>
        </div>
        <div className="h-px bg-border/40" />
        <div className="flex items-center justify-between">
          <span className="text-xs text-muted-foreground">Webhook URL</span>
          <code className="text-[11px] text-violet-400 bg-violet-500/10 px-2 py-0.5 rounded font-mono">
            https://stryda.ai/hook/...
          </code>
        </div>
      </Card>
    </div>
  );
}

/* ════════════════════════════════════════════════════════════════
   OnboardingWizard (exported)
   ════════════════════════════════════════════════════════════════ */

export default function OnboardingWizard({ onDismiss }: { onDismiss?: () => void }) {
  const navigate = useNavigate();
  const [step, setStep] = useState(0);
  const [submitting, setSubmitting] = useState(false);

  // Form state
  const [companyName, setCompanyName] = useState('');
  const [industry, setIndustry] = useState('');
  const [selectedTools, setSelectedTools] = useState<Set<string>>(new Set());
  const [agentName, setAgentName] = useState('');
  const [teamSize, setTeamSize] = useState('');
  const [inviteEmail, setInviteEmail] = useState('');

  // Derived source type from selected tools
  const sourceType = useMemo(() => {
    const tools = Array.from(selectedTools).filter(t => t !== 'none');
    return tools[0] ?? '';
  }, [selectedTools]);

  const toggleTool = useCallback((id: string) => {
    setSelectedTools((prev) => {
      const next = new Set(prev);
      if (id === 'none') {
        // If selecting "none", clear others
        return next.has('none') ? new Set() : new Set(['none']);
      }
      // If selecting a tool, remove "none"
      next.delete('none');
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }, []);

  const canProceed = useMemo(() => {
    switch (step) {
      case 0: return companyName.trim().length > 0;
      case 1: return selectedTools.size > 0;
      case 2: return agentName.trim().length > 0;
      case 3: return teamSize.length > 0;
      case 4: return true;
      default: return false;
    }
  }, [step, companyName, selectedTools, agentName, teamSize]);

  const handleNext = useCallback(async () => {
    if (step < TOTAL_STEPS - 1) {
      setStep(step + 1);
      return;
    }

    // Final step — seed workspace
    setSubmitting(true);
    try {
      await apiFetch('/api/governance/seed', {
        method: 'POST',
        body: JSON.stringify({
          company_name: companyName,
          industry,
          tools: Array.from(selectedTools),
          first_agent_name: agentName,
          source_type: sourceType,
          team_size: teamSize,
          invite_email: inviteEmail || undefined,
        }),
      });
    } catch {
      // Continue to dashboard even if seed fails — workspace is usable
    } finally {
      setSubmitting(false);
      navigate('/dashboard');
    }
  }, [step, companyName, industry, selectedTools, agentName, sourceType, teamSize, inviteEmail, navigate]);

  const handleBack = useCallback(() => {
    if (step > 0) setStep(step - 1);
  }, [step]);

  const handleSkip = useCallback(() => {
    if (step < TOTAL_STEPS - 1) {
      setStep(step + 1);
    }
  }, [step]);

  return (
    <div className="fixed inset-0 z-50 bg-background/95 backdrop-blur-sm flex items-center justify-center">
      <div className="w-full max-w-2xl mx-auto px-6">
        {/* Top bar */}
        <div className="flex items-center justify-between mb-10">
          <ProgressDots current={step} total={TOTAL_STEPS} />
          <div className="flex items-center gap-3">
            <span className="text-[11px] text-muted-foreground/50">
              Step {step + 1} of {TOTAL_STEPS}
            </span>
            {onDismiss && (
              <button
                onClick={onDismiss}
                className="w-8 h-8 rounded-full flex items-center justify-center text-muted-foreground/50 hover:text-muted-foreground hover:bg-muted/50 transition-colors"
                aria-label="Close onboarding"
              >
                <X size={16} />
              </button>
            )}
          </div>
        </div>

        {/* Step content */}
        <div className="min-h-[400px] flex items-center justify-center">
          {step === 0 && (
            <StepWelcome
              companyName={companyName}
              industry={industry}
              onCompanyChange={setCompanyName}
              onIndustryChange={setIndustry}
            />
          )}
          {step === 1 && (
            <StepStack selected={selectedTools} onToggle={toggleTool} />
          )}
          {step === 2 && (
            <StepFirstAgent
              agentName={agentName}
              sourceType={sourceType}
              onAgentNameChange={setAgentName}
            />
          )}
          {step === 3 && (
            <StepTeam
              teamSize={teamSize}
              inviteEmail={inviteEmail}
              onTeamSizeChange={setTeamSize}
              onInviteEmailChange={setInviteEmail}
            />
          )}
          {step === 4 && (
            <StepDone companyName={companyName} agentName={agentName} />
          )}
        </div>

        {/* Navigation buttons */}
        <div className="flex items-center justify-between mt-10">
          <div>
            {step > 0 && (
              <Button
                variant="ghost"
                onClick={handleBack}
                className="gap-1.5 text-muted-foreground"
              >
                <ArrowLeft size={14} /> Back
              </Button>
            )}
          </div>

          <div className="flex items-center gap-3">
            {step < TOTAL_STEPS - 1 && step > 0 && (
              <Button
                variant="ghost"
                onClick={handleSkip}
                className="text-muted-foreground/60 text-xs"
              >
                Skip
              </Button>
            )}
            <Button
              onClick={handleNext}
              disabled={!canProceed || submitting}
              className="gap-2 min-w-[140px]"
            >
              {step === TOTAL_STEPS - 1 ? (
                submitting ? 'Setting up...' : (
                  <>
                    Go to Dashboard
                    <Rocket size={14} />
                  </>
                )
              ) : (
                <>
                  Continue
                  <ArrowRight size={14} />
                </>
              )}
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}
