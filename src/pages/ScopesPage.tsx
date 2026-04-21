import { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Plus, Search, Shield, Loader2, Trash2, Pencil, ChevronRight,
} from 'lucide-react';
import { authedFetch } from '../lib/authedFetch';
import { toast } from '../hooks/useToast';
import { usePageTitle } from '../hooks/usePageTitle';
import { Card, CardContent } from '../components/ui/card';
import { Button } from '../components/ui/button';
import { Badge } from '../components/ui/badge';
import { Input } from '../components/ui/input';
import { cn } from '../lib/utils';

interface ScopeRule {
  action_type: string;
  permission: 'auto_approve' | 'require_approval' | 'deny';
  cost_limit?: number;
}

interface CostCaps {
  per_run?: number;
  daily?: number;
  monthly?: number;
}

interface Scope {
  id: string;
  name: string;
  description: string;
  is_default: boolean;
  rules: ScopeRule[];
  cost_caps: CostCaps;
  created_at: string | null;
  updated_at: string | null;
}

export default function ScopesPage() {
  usePageTitle('Scopes');
  const navigate = useNavigate();
  const [scopes, setScopes] = useState<Scope[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [deletingId, setDeletingId] = useState<string | null>(null);

  const fetchScopes = useCallback(async () => {
    setLoading(true);
    try {
      const resp = await authedFetch<{ scopes: Scope[] }>('/api/governance/scopes');
      setScopes(resp.scopes || []);
    } catch (err) {
      toast({
        title: 'Could not load scopes',
        description: err instanceof Error ? err.message : 'Try again',
        variant: 'destructive',
      });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchScopes();
  }, [fetchScopes]);

  const handleDelete = useCallback(async (scope: Scope) => {
    if (scope.is_default) {
      toast({
        title: 'Cannot delete default scope',
        description: 'Mark another scope as default first.',
        variant: 'destructive',
      });
      return;
    }
    if (!window.confirm(`Delete scope "${scope.name}"? Agents assigned to it will fall back to the default scope.`)) return;
    setDeletingId(scope.id);
    try {
      await authedFetch(`/api/governance/scopes/${scope.id}`, { method: 'DELETE' });
      setScopes((prev) => prev.filter((s) => s.id !== scope.id));
      toast({ title: 'Scope deleted', description: scope.name, variant: 'default' });
    } catch (err) {
      toast({
        title: 'Delete failed',
        description: err instanceof Error ? err.message : 'Try again',
        variant: 'destructive',
      });
    } finally {
      setDeletingId(null);
    }
  }, []);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return scopes;
    return scopes.filter(
      (s) =>
        s.name.toLowerCase().includes(q) ||
        (s.description || '').toLowerCase().includes(q),
    );
  }, [scopes, search]);

  const stats = useMemo(() => {
    const totalRules = scopes.reduce((sum, s) => sum + s.rules.length, 0);
    const defaultCount = scopes.filter((s) => s.is_default).length;
    return { total: scopes.length, totalRules, defaultCount };
  }, [scopes]);

  return (
    <div className="flex flex-col gap-4 sm:gap-6 p-4 sm:p-6 max-w-7xl mx-auto animate-fade-in">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-3">
          <div className="p-2 rounded-lg bg-emerald-500/10">
            <Shield className="h-6 w-6 text-emerald-600 dark:text-emerald-400" />
          </div>
          <div>
            <h1 className="text-2xl font-bold tracking-tight">Scopes</h1>
            <p className="text-sm text-muted-foreground">
              Authorization boundaries — define which action types each agent can take.
            </p>
          </div>
        </div>
        <Button className="gap-2" onClick={() => navigate('/scopes/new')}>
          <Plus className="h-4 w-4" />
          New Scope
        </Button>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <StatCard label="Total scopes" value={stats.total} />
        <StatCard label="Rules across scopes" value={stats.totalRules} />
        <StatCard label="Default scope" value={stats.defaultCount > 0 ? 'set' : 'none'} tone={stats.defaultCount === 0 ? 'warn' : 'ok'} />
      </div>

      <div className="relative">
        <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
        <Input
          placeholder="Search scopes..."
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          className="pl-9"
        />
      </div>

      {loading ? (
        <div className="flex items-center justify-center py-16 text-muted-foreground text-sm">
          <Loader2 size={14} className="animate-spin mr-2" />Loading scopes…
        </div>
      ) : filtered.length === 0 ? (
        <Card>
          <CardContent className="flex flex-col items-center justify-center py-12 text-center">
            <Shield size={24} className="text-muted-foreground/40 mb-3" />
            {scopes.length === 0 ? (
              <>
                <p className="text-sm font-medium mb-1">No scopes yet</p>
                <p className="text-xs text-muted-foreground mb-4">
                  Create a scope to define what action types an agent can take.
                </p>
                <Button onClick={() => navigate('/scopes/new')} className="gap-2">
                  <Plus className="h-4 w-4" />Create your first scope
                </Button>
              </>
            ) : (
              <p className="text-sm text-muted-foreground">No scopes match "{search}".</p>
            )}
          </CardContent>
        </Card>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {filtered.map((s) => (
            <ScopeRow
              key={s.id}
              scope={s}
              onEdit={() => navigate(`/scopes/${s.id}/edit`)}
              onDelete={() => handleDelete(s)}
              deleting={deletingId === s.id}
            />
          ))}
        </div>
      )}
    </div>
  );
}

function StatCard({ label, value, tone = 'ok' }: { label: string; value: number | string; tone?: 'ok' | 'warn' }) {
  return (
    <Card>
      <CardContent className="flex items-center justify-between p-5">
        <div>
          <p className="text-sm text-muted-foreground">{label}</p>
          <p className={cn(
            'text-2xl font-semibold tracking-tight',
            tone === 'warn' && 'text-amber-600 dark:text-amber-400',
          )}>{value}</p>
        </div>
      </CardContent>
    </Card>
  );
}

function permissionBadge(perm: ScopeRule['permission']): { label: string; className: string } {
  switch (perm) {
    case 'auto_approve':
      return { label: 'auto', className: 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 border-emerald-500/20' };
    case 'require_approval':
      return { label: 'approval', className: 'bg-amber-500/10 text-amber-700 dark:text-amber-400 border-amber-500/20' };
    case 'deny':
      return { label: 'deny', className: 'bg-red-500/10 text-red-700 dark:text-red-400 border-red-500/20' };
  }
}

function ScopeRow({
  scope,
  onEdit,
  onDelete,
  deleting,
}: {
  scope: Scope;
  onEdit: () => void;
  onDelete: () => void;
  deleting: boolean;
}) {
  // Show up to 4 rules inline; rest live on the edit page.
  const previewRules = scope.rules.slice(0, 4);
  const hiddenRuleCount = scope.rules.length - previewRules.length;

  return (
    <Card className="group hover:border-primary/40 transition-colors">
      <CardContent className="p-5">
        <div className="flex items-start justify-between gap-3">
          <button
            type="button"
            onClick={onEdit}
            className="flex-1 text-left min-w-0"
          >
            <div className="flex items-center gap-2 mb-1">
              <Shield size={14} className="text-emerald-600 dark:text-emerald-400 shrink-0" />
              <span className="text-sm font-semibold truncate">{scope.name}</span>
              {scope.is_default && (
                <Badge variant="secondary" className="text-[10px] px-1.5 py-0">default</Badge>
              )}
            </div>
            {scope.description && (
              <p className="text-xs text-muted-foreground line-clamp-2">{scope.description}</p>
            )}
          </button>
          <div className="flex items-center gap-1 shrink-0">
            <Button variant="ghost" size="icon" className="h-7 w-7" onClick={onEdit} aria-label="Edit scope">
              <Pencil size={13} />
            </Button>
            <Button
              variant="ghost"
              size="icon"
              className="h-7 w-7 text-destructive hover:text-destructive"
              onClick={onDelete}
              disabled={deleting || scope.is_default}
              aria-label="Delete scope"
              title={scope.is_default ? 'Default scope cannot be deleted' : 'Delete scope'}
            >
              {deleting ? <Loader2 size={13} className="animate-spin" /> : <Trash2 size={13} />}
            </Button>
          </div>
        </div>

        {previewRules.length > 0 && (
          <div className="mt-3 space-y-1">
            {previewRules.map((r, i) => {
              const b = permissionBadge(r.permission);
              return (
                <div key={`${r.action_type}-${i}`} className="flex items-center justify-between text-[11px]">
                  <code className="font-mono text-foreground/80 truncate">{r.action_type}</code>
                  <span className={cn('text-[10px] font-medium px-1.5 py-0.5 rounded-full border shrink-0', b.className)}>
                    {b.label}
                  </span>
                </div>
              );
            })}
            {hiddenRuleCount > 0 && (
              <button
                type="button"
                onClick={onEdit}
                className="text-[11px] text-muted-foreground hover:text-foreground flex items-center gap-1"
              >
                +{hiddenRuleCount} more rule{hiddenRuleCount === 1 ? '' : 's'}
                <ChevronRight size={10} />
              </button>
            )}
          </div>
        )}

        {(scope.cost_caps.per_run || scope.cost_caps.daily || scope.cost_caps.monthly) && (
          <div className="mt-3 pt-3 border-t border-border/60 text-[11px] text-muted-foreground flex flex-wrap gap-x-3 gap-y-1">
            {scope.cost_caps.per_run != null && <span>${scope.cost_caps.per_run.toFixed(2)}/run</span>}
            {scope.cost_caps.daily != null && <span>${scope.cost_caps.daily.toFixed(2)}/day</span>}
            {scope.cost_caps.monthly != null && <span>${scope.cost_caps.monthly.toFixed(2)}/month</span>}
          </div>
        )}
      </CardContent>
    </Card>
  );
}
