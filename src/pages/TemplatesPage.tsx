import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { BookTemplate, GitBranch, Shield, Bot, Copy, Loader2 } from 'lucide-react';
import { useApi } from '../api/useApi';
import type { TemplateOut } from '../api/client';
import { Button } from '../components/ui/button';
import { Badge } from '../components/ui/badge';
import { Card, CardContent } from '../components/ui/card';
import { cn } from '../lib/utils';

export default function TemplatesPage() {
  const [items, setItems] = useState<TemplateOut[]>([]);
  const [categories, setCategories] = useState<string[]>([]);
  const [selectedCat, setSelectedCat] = useState('');
  const [loading, setLoading] = useState(true);
  const [cloning, setCloning] = useState<string | null>(null);
  const navigate = useNavigate();
  const api = useApi();

  const [error, setError] = useState<string | null>(null);

  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => {
    Promise.all([api.templates.list(), api.templates.categories()])
      .then(([t, c]) => { setItems(t); setCategories(c); })
      .catch((e) => setError((e as Error).message || 'Failed to load templates'))
      .finally(() => setLoading(false));
  }, []);

  const filtered = selectedCat ? items.filter(t => t.template_category === selectedCat) : items;

  const handleClone = async (id: string) => {
    setCloning(id);
    try {
      const wf = await api.templates.clone(id);
      navigate(`/workflows/${wf.id}`);
    } catch (e) {
      if (import.meta.env.DEV) console.error('Failed to clone template:', e);
      setError((e as Error).message || 'Failed to clone template');
      setTimeout(() => setError(null), 4000);
    } finally { setCloning(null); }
  };

  return (
    <div className="p-8 lg:p-12 max-w-6xl mx-auto animate-fade-in">
      <div className="mb-10">
        <h1 className="text-3xl font-semibold tracking-tight">Templates</h1>
        <p className="text-muted-foreground mt-1">Pre-built workflows ready to customize and deploy</p>
      </div>

      {/* Category filter */}
      <div className="flex gap-1 mb-8 border-b border-border">
        <button onClick={() => setSelectedCat('')} className={cn(
          'px-4 py-2.5 text-sm font-medium border-b-2 -mb-px transition-colors',
          !selectedCat ? 'border-foreground text-foreground' : 'border-transparent text-muted-foreground hover:text-foreground',
        )}>All</button>
        {categories.map(c => (
          <button key={c} onClick={() => setSelectedCat(c)} className={cn(
            'px-4 py-2.5 text-sm font-medium border-b-2 -mb-px transition-colors capitalize',
            selectedCat === c ? 'border-foreground text-foreground' : 'border-transparent text-muted-foreground hover:text-foreground',
          )}>{c.replaceAll('-', ' ')}</button>
        ))}
      </div>

      {/* Error toast */}
      {error && (
        <div className="bg-destructive/5 border border-destructive/20 rounded-lg p-4 mb-6 text-sm text-destructive">
          {error}
        </div>
      )}

      {loading ? (
        <div className="flex justify-center py-20"><Loader2 size={20} className="animate-spin text-muted-foreground" /></div>
      ) : filtered.length === 0 ? (
        <div className="text-center py-20">
          <BookTemplate size={28} className="text-muted-foreground/30 mx-auto mb-4" />
          <p className="text-muted-foreground">No templates in this category</p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {filtered.map((t, i) => {
            const nodes = t.canvas_data?.nodes || [];
            const nodeCount = nodes.length;
            const aiCount = nodes.filter((n: any) => n.data && ['ai_action', 'ai_decision', 'ai_transform'].includes(n.data.type)).length;
            const hitlCount = nodes.filter((n: any) => n.data?.requiresApproval).length;
            return (
              <Card key={t.id} className="group hover:border-foreground/10 transition-colors animate-fade-in" style={{ animationDelay: `${i * 40}ms` }}>
                <CardContent className="p-5">
                  <div className="flex items-start justify-between mb-3">
                    <Badge variant="secondary" className="capitalize text-[10px]">{t.template_category.replaceAll('-', ' ')}</Badge>
                  </div>
                  <h3 className="text-base font-semibold mb-1">{t.name}</h3>
                  <p className="text-xs text-muted-foreground line-clamp-2 mb-4">{t.description}</p>
                  <div className="flex items-center gap-3 text-xs text-muted-foreground mb-4">
                    <span className="flex items-center gap-1"><GitBranch size={10} /> {nodeCount} nodes</span>
                    {aiCount > 0 && <span className="flex items-center gap-1"><Bot size={10} /> {aiCount} AI</span>}
                    {hitlCount > 0 && <span className="flex items-center gap-1"><Shield size={10} /> {hitlCount} gates</span>}
                  </div>
                  <Button size="sm" className="w-full" onClick={() => handleClone(t.id)} disabled={cloning === t.id}>
                    {cloning === t.id ? <><Loader2 size={12} className="animate-spin" /> Cloning...</> : <><Copy size={12} /> Use template</>}
                  </Button>
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}
    </div>
  );
}
