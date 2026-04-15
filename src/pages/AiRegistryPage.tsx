import { useState } from 'react';
import { Layers, Search, Plus, Shield, AlertTriangle, Bot, GitBranch, MessageSquare, ChevronRight, Check, X } from 'lucide-react';
import { Button } from '../components/ui/button';
import { Card, CardContent } from '../components/ui/card';
import { Badge } from '../components/ui/badge';
import { Input } from '../components/ui/input';
import { cn } from '../lib/utils';

interface AISystem {
  id: string; name: string; type: 'workflow' | 'agent' | 'chatbot'; model: string;
  risk_level: 'critical' | 'high' | 'medium' | 'low'; owner: string; status: 'active' | 'inactive' | 'draft';
  has_guardrails: boolean; has_approval: boolean; has_budget: boolean; last_active: string;
}

/* Demo data — keep populated so the page looks complete in demos */
const DEMO_SYSTEMS: AISystem[] = [
  { id: '1', name: 'Customer Support Chatbot', type: 'chatbot', model: 'claude-sonnet-4', risk_level: 'high', owner: 'Sarah Chen', status: 'active', has_guardrails: true, has_approval: true, has_budget: true, last_active: '2 min ago' },
  { id: '2', name: 'Resume Screening Agent', type: 'agent', model: 'gpt-4.1', risk_level: 'critical', owner: 'James Miller', status: 'active', has_guardrails: true, has_approval: true, has_budget: false, last_active: '1 hour ago' },
  { id: '3', name: 'Sales Lead Qualifier', type: 'workflow', model: 'claude-sonnet-4', risk_level: 'medium', owner: 'Alex Kim', status: 'active', has_guardrails: true, has_approval: false, has_budget: true, last_active: '5 min ago' },
  { id: '4', name: 'Content Moderation AI', type: 'agent', model: 'claude-opus-4', risk_level: 'high', owner: 'Priya Patel', status: 'active', has_guardrails: true, has_approval: true, has_budget: true, last_active: '30 sec ago' },
  { id: '5', name: 'Internal Knowledge Bot', type: 'chatbot', model: 'claude-haiku-4', risk_level: 'low', owner: 'David Park', status: 'active', has_guardrails: true, has_approval: false, has_budget: false, last_active: '10 min ago' },
  { id: '6', name: 'Fraud Detection Model', type: 'workflow', model: 'gpt-4.1', risk_level: 'critical', owner: 'Maria Garcia', status: 'active', has_guardrails: true, has_approval: true, has_budget: true, last_active: '1 min ago' },
  { id: '7', name: 'Email Drafting Assistant', type: 'chatbot', model: 'claude-haiku-4', risk_level: 'low', owner: 'Tom Wilson', status: 'active', has_guardrails: false, has_approval: false, has_budget: false, last_active: '3 hours ago' },
  { id: '8', name: 'Hiring Bias Checker', type: 'agent', model: 'claude-sonnet-4', risk_level: 'high', owner: 'Lisa Zhang', status: 'active', has_guardrails: true, has_approval: true, has_budget: false, last_active: '2 hours ago' },
  { id: '9', name: 'Expense Categorizer', type: 'workflow', model: 'claude-haiku-4', risk_level: 'low', owner: 'Chris Taylor', status: 'active', has_guardrails: false, has_approval: false, has_budget: true, last_active: '1 day ago' },
];

const TYPE_ICON = { workflow: GitBranch, agent: Bot, chatbot: MessageSquare };
const RISK_COLOR = { critical: 'bg-red-500/10 text-red-600 dark:text-red-400 border-red-500/20', high: 'bg-amber-500/10 text-amber-600 dark:text-amber-400 border-amber-500/20', medium: 'bg-blue-500/10 text-blue-600 dark:text-blue-400 border-blue-500/20', low: 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/20' };

export default function AiRegistryPage() {
  const [search, setSearch] = useState('');
  const [typeFilter, setTypeFilter] = useState<string>('all');
  const [riskFilter, setRiskFilter] = useState<string>('all');
  const [expandedId, setExpandedId] = useState<string | null>(null);

  const filtered = DEMO_SYSTEMS.filter(s => {
    if (typeFilter !== 'all' && s.type !== typeFilter) return false;
    if (riskFilter !== 'all' && s.risk_level !== riskFilter) return false;
    if (search.trim()) {
      const q = search.toLowerCase();
      return (s.name || '').toLowerCase().includes(q) || (s.owner || '').toLowerCase().includes(q) || (s.model || '').toLowerCase().includes(q);
    }
    return true;
  });

  const stats = {
    total: DEMO_SYSTEMS.length,
    high_risk: DEMO_SYSTEMS.filter(s => s.risk_level === 'critical' || s.risk_level === 'high').length,
    with_guardrails: DEMO_SYSTEMS.filter(s => s.has_guardrails).length,
    with_approval: DEMO_SYSTEMS.filter(s => s.has_approval).length,
  };

  return (
    <div className="p-6 max-w-[1400px] mx-auto space-y-6">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-primary/10 flex items-center justify-center">
            <Layers size={20} className="text-primary" aria-hidden="true" />
          </div>
          <div>
            <h1 className="text-2xl font-bold tracking-tight text-foreground">AI Registry</h1>
            <p className="text-sm text-muted-foreground">Catalog, classify, and track all AI systems in your organization</p>
          </div>
        </div>
        <Button size="sm" className="rounded-lg"><Plus size={14} className="mr-1.5" aria-hidden="true" /> Register System</Button>
      </div>

      {/* Stats */}
      <div className="grid grid-cols-4 gap-4">
        {[
          { label: 'Total Systems', value: stats.total, icon: Layers, color: 'text-blue-600 dark:text-blue-400', bg: 'bg-blue-500/10' },
          { label: 'High Risk', value: stats.high_risk, icon: AlertTriangle, color: 'text-amber-600 dark:text-amber-400', bg: 'bg-amber-500/10' },
          { label: 'With Guardrails', value: stats.with_guardrails, icon: Shield, color: 'text-emerald-600 dark:text-emerald-400', bg: 'bg-emerald-500/10' },
          { label: 'With Approvals', value: stats.with_approval, icon: Check, color: 'text-violet-600 dark:text-violet-400', bg: 'bg-violet-500/10' },
        ].map(s => (
          <Card key={s.label} className="rounded-xl">
            <CardContent className="p-5">
              <div className="flex items-center gap-3">
                <div className={cn('w-10 h-10 rounded-lg flex items-center justify-center', s.bg)}>
                  <s.icon size={18} className={s.color} aria-hidden="true" />
                </div>
                <div>
                  <p className="text-2xl font-bold text-foreground">{s.value}</p>
                  <p className="text-xs text-muted-foreground">{s.label}</p>
                </div>
              </div>
            </CardContent>
          </Card>
        ))}
      </div>

      {/* Filters */}
      <div className="flex gap-3">
        <div className="relative flex-1">
          <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
          <Input value={search} onChange={e => setSearch(e.target.value)} placeholder="Search by name, owner, or model..." className="pl-9" aria-label="Search AI systems" />
        </div>
        <select value={typeFilter} onChange={e => setTypeFilter(e.target.value)} aria-label="Filter by type" className="h-9 px-3 rounded-lg border bg-background text-sm">
          <option value="all">All Types</option>
          <option value="workflow">Workflows</option>
          <option value="agent">Agents</option>
          <option value="chatbot">Chatbots</option>
        </select>
        <select value={riskFilter} onChange={e => setRiskFilter(e.target.value)} aria-label="Filter by risk" className="h-9 px-3 rounded-lg border bg-background text-sm">
          <option value="all">All Risk Levels</option>
          <option value="critical">Critical</option>
          <option value="high">High</option>
          <option value="medium">Medium</option>
          <option value="low">Low</option>
        </select>
      </div>

      {/* Registry Table */}
      <div className="border rounded-xl overflow-hidden bg-card">
        <table className="w-full text-sm" role="table">
          <thead>
            <tr className="border-b bg-muted/30">
              <th scope="col" className="text-left p-3 pl-4 font-medium text-muted-foreground text-xs uppercase tracking-wider">System</th>
              <th scope="col" className="text-left p-3 font-medium text-muted-foreground text-xs uppercase tracking-wider">Type</th>
              <th scope="col" className="text-left p-3 font-medium text-muted-foreground text-xs uppercase tracking-wider">Model</th>
              <th scope="col" className="text-left p-3 font-medium text-muted-foreground text-xs uppercase tracking-wider">Risk</th>
              <th scope="col" className="text-left p-3 font-medium text-muted-foreground text-xs uppercase tracking-wider">Owner</th>
              <th scope="col" className="text-left p-3 font-medium text-muted-foreground text-xs uppercase tracking-wider">Controls</th>
              <th scope="col" className="text-left p-3 font-medium text-muted-foreground text-xs uppercase tracking-wider">Last Active</th>
            </tr>
          </thead>
          <tbody>
            {filtered.map(s => {
              const TypeIcon = TYPE_ICON[s.type];
              return (
                <tr key={s.id} className="border-b last:border-0 hover:bg-muted/20 cursor-pointer transition-colors" onClick={() => setExpandedId(expandedId === s.id ? null : s.id)}>
                  <td className="p-3 pl-4">
                    <div className="flex items-center gap-2">
                      <ChevronRight size={14} className={cn('text-muted-foreground transition-transform', expandedId === s.id && 'rotate-90')} aria-hidden="true" />
                      <span className="font-medium text-foreground">{s.name}</span>
                    </div>
                  </td>
                  <td className="p-3">
                    <div className="flex items-center gap-1.5">
                      <TypeIcon size={14} className="text-muted-foreground" aria-hidden="true" />
                      <span className="capitalize text-muted-foreground">{s.type}</span>
                    </div>
                  </td>
                  <td className="p-3 text-muted-foreground text-xs font-mono">{s.model}</td>
                  <td className="p-3"><Badge variant="outline" className={cn('text-[10px] capitalize rounded-full', RISK_COLOR[s.risk_level])}>{s.risk_level}</Badge></td>
                  <td className="p-3 text-muted-foreground">{s.owner}</td>
                  <td className="p-3">
                    <div className="flex gap-1">
                      {s.has_guardrails && <Badge variant="outline" className="text-[9px] bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/20">Guardrails</Badge>}
                      {s.has_approval && <Badge variant="outline" className="text-[9px] bg-blue-500/10 text-blue-600 dark:text-blue-400 border-blue-500/20">Approval</Badge>}
                      {s.has_budget && <Badge variant="outline" className="text-[9px] bg-violet-500/10 text-violet-600 dark:text-violet-400 border-violet-500/20">Budget</Badge>}
                      {!s.has_guardrails && !s.has_approval && !s.has_budget && <span className="text-[10px] text-destructive">No controls</span>}
                    </div>
                  </td>
                  <td className="p-3 text-muted-foreground text-xs">{s.last_active}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
        {filtered.length === 0 && (
          <div className="text-center py-12 text-muted-foreground">
            <Layers size={24} className="mx-auto mb-2 opacity-30" aria-hidden="true" />
            <p className="text-sm font-medium">No systems found</p>
            <p className="text-xs mt-1">Try adjusting your filters or register a new AI system.</p>
          </div>
        )}
      </div>
    </div>
  );
}
