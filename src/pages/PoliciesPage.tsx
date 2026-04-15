import { useState } from 'react';
import {
  Plus,
  Search,
  Shield,
  ShieldCheck,
  AlertTriangle,
  Activity,
  Clock,
  Filter,
  MoreHorizontal,
  FileText,
  Ban,
  Pause,
  Bell,
  Skull,
  Eye,
  ChevronDown,
} from 'lucide-react';
import { Card, CardContent } from '../components/ui/card';
import { Button } from '../components/ui/button';
import { Badge } from '../components/ui/badge';
import { Input } from '../components/ui/input';
import { cn } from '../lib/utils';

/* ── Types ── */

interface Policy {
  id: string;
  name: string;
  type: PolicyType;
  scope: string;
  enforcement: EnforcementAction;
  status: 'Active' | 'Draft' | 'Disabled';
  violations: number;
  lastUpdated: string;
}

type PolicyType =
  | 'Approval'
  | 'Cost'
  | 'Data Privacy'
  | 'Compliance'
  | 'Operational'
  | 'Content Safety'
  | 'Fairness'
  | 'Reporting';

type EnforcementAction = 'Block' | 'Pause' | 'Alert' | 'Kill';

/* ── Demo Data ── */

const DEMO_POLICIES: Policy[] = [
  {
    id: 'pol-001',
    name: 'Customer-facing AI requires human approval',
    type: 'Approval',
    scope: 'All customer agents',
    enforcement: 'Block',
    status: 'Active',
    violations: 0,
    lastUpdated: '2026-04-12',
  },
  {
    id: 'pol-002',
    name: 'No AI spend over $50 without manager approval',
    type: 'Cost',
    scope: 'All workflows',
    enforcement: 'Pause',
    status: 'Active',
    violations: 7,
    lastUpdated: '2026-04-10',
  },
  {
    id: 'pol-003',
    name: 'PII must be redacted before AI processing',
    type: 'Data Privacy',
    scope: 'All systems',
    enforcement: 'Block',
    status: 'Active',
    violations: 3,
    lastUpdated: '2026-04-13',
  },
  {
    id: 'pol-004',
    name: 'EU AI Act high-risk systems require documentation',
    type: 'Compliance',
    scope: 'High-risk systems',
    enforcement: 'Alert',
    status: 'Active',
    violations: 12,
    lastUpdated: '2026-04-08',
  },
  {
    id: 'pol-005',
    name: 'Agent runtime limited to 5 minutes',
    type: 'Operational',
    scope: 'Autonomous agents',
    enforcement: 'Kill',
    status: 'Active',
    violations: 2,
    lastUpdated: '2026-04-11',
  },
  {
    id: 'pol-006',
    name: 'Content must pass toxicity filter',
    type: 'Content Safety',
    scope: 'Chatbots',
    enforcement: 'Block',
    status: 'Active',
    violations: 0,
    lastUpdated: '2026-04-14',
  },
  {
    id: 'pol-007',
    name: 'Model outputs require bias check for hiring',
    type: 'Fairness',
    scope: 'HR workflows',
    enforcement: 'Pause',
    status: 'Draft',
    violations: 0,
    lastUpdated: '2026-04-09',
  },
  {
    id: 'pol-008',
    name: 'Weekly governance report to compliance team',
    type: 'Reporting',
    scope: 'Organization',
    enforcement: 'Alert',
    status: 'Active',
    violations: 0,
    lastUpdated: '2026-04-07',
  },
];

/* ── Style Maps ── */

const TYPE_BADGE_VARIANT: Record<PolicyType, 'default' | 'secondary' | 'outline' | 'destructive' | 'info' | 'success' | 'warning'> = {
  Approval: 'info',
  Cost: 'warning',
  'Data Privacy': 'destructive',
  Compliance: 'default',
  Operational: 'secondary',
  'Content Safety': 'success',
  Fairness: 'outline',
  Reporting: 'secondary',
};

const ENFORCEMENT_CONFIG: Record<EnforcementAction, { icon: typeof Ban; label: string; className: string }> = {
  Block: { icon: Ban, label: 'Block', className: 'text-red-600 dark:text-red-400' },
  Pause: { icon: Pause, label: 'Pause', className: 'text-amber-600 dark:text-amber-400' },
  Alert: { icon: Bell, label: 'Alert', className: 'text-blue-600 dark:text-blue-400' },
  Kill: { icon: Skull, label: 'Kill', className: 'text-red-700 dark:text-red-300' },
};

const STATUS_STYLES: Record<string, string> = {
  Active: 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 border-emerald-500/30',
  Draft: 'bg-gray-500/10 text-gray-600 dark:text-gray-400 border-gray-500/30',
  Disabled: 'bg-red-500/10 text-red-600 dark:text-red-400 border-red-500/30',
};

/* ── Stats ── */

const STATS = [
  { label: 'Active Policies', value: '23', icon: ShieldCheck, color: 'text-emerald-600 dark:text-emerald-400', bg: 'bg-emerald-500/10' },
  { label: 'Violations Today', value: '3', icon: AlertTriangle, color: 'text-red-600 dark:text-red-400', bg: 'bg-red-500/10' },
  { label: 'Enforcement Rate', value: '98.7%', icon: Activity, color: 'text-blue-600 dark:text-blue-400', bg: 'bg-blue-500/10' },
  { label: 'Policies Pending Review', value: '5', icon: Clock, color: 'text-amber-600 dark:text-amber-400', bg: 'bg-amber-500/10' },
];

/* ── Component ── */

export default function PoliciesPage() {
  const [searchQuery, setSearchQuery] = useState('');
  const [typeFilter, setTypeFilter] = useState<PolicyType | 'All'>('All');
  const [statusFilter, setStatusFilter] = useState<Policy['status'] | 'All'>('All');
  const [showTypeDropdown, setShowTypeDropdown] = useState(false);
  const [showStatusDropdown, setShowStatusDropdown] = useState(false);

  const allTypes: (PolicyType | 'All')[] = [
    'All', 'Approval', 'Cost', 'Data Privacy', 'Compliance',
    'Operational', 'Content Safety', 'Fairness', 'Reporting',
  ];

  const allStatuses: (Policy['status'] | 'All')[] = ['All', 'Active', 'Draft', 'Disabled'];

  const filtered = DEMO_POLICIES.filter((p) => {
    const matchesSearch =
      !searchQuery ||
      p.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
      p.scope.toLowerCase().includes(searchQuery.toLowerCase());
    const matchesType = typeFilter === 'All' || p.type === typeFilter;
    const matchesStatus = statusFilter === 'All' || p.status === statusFilter;
    return matchesSearch && matchesType && matchesStatus;
  });

  return (
    <div className="flex flex-col gap-6 p-6 max-w-7xl mx-auto">
      {/* ── Header ── */}
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-3">
          <div className="p-2 rounded-lg bg-violet-500/10">
            <Shield className="h-6 w-6 text-violet-600 dark:text-violet-400" />
          </div>
          <div>
            <h1 className="text-2xl font-bold tracking-tight">Policy Engine</h1>
            <p className="text-sm text-muted-foreground">
              Define and enforce governance rules across your AI operations
            </p>
          </div>
        </div>
        <Button className="gap-2">
          <Plus className="h-4 w-4" />
          Create Policy
        </Button>
      </div>

      {/* ── Stats Row ── */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {STATS.map((stat) => (
          <Card key={stat.label}>
            <CardContent className="flex items-center gap-4 p-5">
              <div className={cn('p-2.5 rounded-lg', stat.bg)}>
                <stat.icon className={cn('h-5 w-5', stat.color)} />
              </div>
              <div>
                <p className="text-sm text-muted-foreground">{stat.label}</p>
                <p className="text-2xl font-semibold tracking-tight">{stat.value}</p>
              </div>
            </CardContent>
          </Card>
        ))}
      </div>

      {/* ── Search & Filters ── */}
      <div className="flex flex-col sm:flex-row gap-3">
        <div className="relative flex-1">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
          <Input
            placeholder="Search policies..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="pl-9"
          />
        </div>

        {/* Type Filter */}
        <div className="relative">
          <Button
            variant="outline"
            className="gap-2 min-w-[150px] justify-between"
            onClick={() => { setShowTypeDropdown(!showTypeDropdown); setShowStatusDropdown(false); }}
          >
            <span className="flex items-center gap-2">
              <Filter className="h-4 w-4" />
              {typeFilter === 'All' ? 'All Types' : typeFilter}
            </span>
            <ChevronDown className="h-3.5 w-3.5 opacity-50" />
          </Button>
          {showTypeDropdown && (
            <div className="absolute right-0 top-full mt-1 z-50 min-w-[180px] rounded-md border bg-popover p-1 shadow-md">
              {allTypes.map((t) => (
                <button
                  key={t}
                  className={cn(
                    'w-full text-left px-3 py-1.5 text-sm rounded-sm hover:bg-accent hover:text-accent-foreground',
                    typeFilter === t && 'bg-accent text-accent-foreground font-medium',
                  )}
                  onClick={() => { setTypeFilter(t); setShowTypeDropdown(false); }}
                >
                  {t === 'All' ? 'All Types' : t}
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Status Filter */}
        <div className="relative">
          <Button
            variant="outline"
            className="gap-2 min-w-[140px] justify-between"
            onClick={() => { setShowStatusDropdown(!showStatusDropdown); setShowTypeDropdown(false); }}
          >
            <span className="flex items-center gap-2">
              <Eye className="h-4 w-4" />
              {statusFilter === 'All' ? 'All Statuses' : statusFilter}
            </span>
            <ChevronDown className="h-3.5 w-3.5 opacity-50" />
          </Button>
          {showStatusDropdown && (
            <div className="absolute right-0 top-full mt-1 z-50 min-w-[150px] rounded-md border bg-popover p-1 shadow-md">
              {allStatuses.map((s) => (
                <button
                  key={s}
                  className={cn(
                    'w-full text-left px-3 py-1.5 text-sm rounded-sm hover:bg-accent hover:text-accent-foreground',
                    statusFilter === s && 'bg-accent text-accent-foreground font-medium',
                  )}
                  onClick={() => { setStatusFilter(s); setShowStatusDropdown(false); }}
                >
                  {s === 'All' ? 'All Statuses' : s}
                </button>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* ── Policies Table ── */}
      <Card>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b bg-muted/50">
                <th className="text-left font-medium text-muted-foreground px-4 py-3">Policy Name</th>
                <th className="text-left font-medium text-muted-foreground px-4 py-3">Type</th>
                <th className="text-left font-medium text-muted-foreground px-4 py-3">Scope</th>
                <th className="text-left font-medium text-muted-foreground px-4 py-3">Enforcement</th>
                <th className="text-left font-medium text-muted-foreground px-4 py-3">Status</th>
                <th className="text-right font-medium text-muted-foreground px-4 py-3">Violations (30d)</th>
                <th className="text-right font-medium text-muted-foreground px-4 py-3 w-10" />
              </tr>
            </thead>
            <tbody>
              {filtered.length === 0 && (
                <tr>
                  <td colSpan={7} className="text-center py-12 text-muted-foreground">
                    <FileText className="h-8 w-8 mx-auto mb-2 opacity-40" />
                    No policies match your filters.
                  </td>
                </tr>
              )}
              {filtered.map((policy) => {
                const enforcement = ENFORCEMENT_CONFIG[policy.enforcement];
                const EnfIcon = enforcement.icon;
                return (
                  <tr
                    key={policy.id}
                    className="border-b last:border-b-0 hover:bg-muted/30 transition-colors"
                  >
                    {/* Name */}
                    <td className="px-4 py-3.5">
                      <div className="flex items-center gap-2.5">
                        <Shield className="h-4 w-4 text-muted-foreground shrink-0" />
                        <span className="font-medium">{policy.name}</span>
                      </div>
                    </td>
                    {/* Type */}
                    <td className="px-4 py-3.5">
                      <Badge variant={TYPE_BADGE_VARIANT[policy.type]}>{policy.type}</Badge>
                    </td>
                    {/* Scope */}
                    <td className="px-4 py-3.5 text-muted-foreground">{policy.scope}</td>
                    {/* Enforcement */}
                    <td className="px-4 py-3.5">
                      <span className={cn('inline-flex items-center gap-1.5 text-sm font-medium', enforcement.className)}>
                        <EnfIcon className="h-3.5 w-3.5" />
                        {enforcement.label}
                      </span>
                    </td>
                    {/* Status */}
                    <td className="px-4 py-3.5">
                      <span
                        className={cn(
                          'inline-flex items-center gap-1.5 text-xs font-medium px-2 py-0.5 rounded-full border',
                          STATUS_STYLES[policy.status],
                        )}
                      >
                        <span
                          className={cn(
                            'h-1.5 w-1.5 rounded-full',
                            policy.status === 'Active' ? 'bg-emerald-500' : policy.status === 'Draft' ? 'bg-gray-400' : 'bg-red-500',
                          )}
                        />
                        {policy.status}
                      </span>
                    </td>
                    {/* Violations */}
                    <td className="px-4 py-3.5 text-right tabular-nums">
                      {policy.violations > 0 ? (
                        <span className="text-red-600 dark:text-red-400 font-medium">{policy.violations}</span>
                      ) : (
                        <span className="text-muted-foreground">0</span>
                      )}
                    </td>
                    {/* Actions */}
                    <td className="px-4 py-3.5 text-right">
                      <Button variant="ghost" size="icon" className="h-8 w-8">
                        <MoreHorizontal className="h-4 w-4" />
                      </Button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        {/* Footer */}
        <div className="flex items-center justify-between px-4 py-3 border-t text-sm text-muted-foreground">
          <span>
            Showing {filtered.length} of {DEMO_POLICIES.length} policies
          </span>
          <span className="text-xs">
            Last synced: just now
          </span>
        </div>
      </Card>
    </div>
  );
}
