import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { BookTemplate, GitBranch, Shield, DollarSign, Copy, Bot, Sparkles } from 'lucide-react';
import { useApi } from '../api/useApi';
import type { TemplateOut } from '../api/client';
import clsx from 'clsx';

const CATEGORY_COLORS: Record<string, string> = {
  'customer-support': 'bg-blue-500/10 text-blue-400 border-blue-500/20',
  'content-moderation': 'bg-purple-500/10 text-purple-400 border-purple-500/20',
  'sales': 'bg-emerald-500/10 text-emerald-400 border-emerald-500/20',
};

export default function TemplatesPage() {
  const [items, setItems] = useState<TemplateOut[]>([]);
  const [categories, setCategories] = useState<string[]>([]);
  const [selectedCat, setSelectedCat] = useState('');
  const [loading, setLoading] = useState(true);
  const [cloning, setCloning] = useState<string | null>(null);
  const navigate = useNavigate();

  const api = useApi();

  useEffect(() => {
    Promise.all([api.templates.list(), api.templates.categories()])
      .then(([t, c]) => { setItems(t); setCategories(c); })
      .finally(() => setLoading(false));
  }, []);

  const filtered = selectedCat ? items.filter((t) => t.template_category === selectedCat) : items;

  const handleClone = async (id: string) => {
    setCloning(id);
    try {
      const wf = await api.templates.clone(id);
      navigate(`/workflows/${wf.id}`);
    } finally { setCloning(null); }
  };

  return (
    <div className="p-8 max-w-7xl mx-auto">
      <div className="flex items-center gap-3 mb-8 animate-fade-in">
        <div className="w-9 h-9 bg-gradient-to-br from-purple-500 to-pink-600 rounded-xl flex items-center justify-center shadow-lg shadow-purple-600/20">
          <BookTemplate size={16} className="text-white" />
        </div>
        <div>
          <h1 className="text-2xl font-bold text-white">Template Library</h1>
          <p className="text-sm text-zinc-500">Start from proven workflows — customize for your use case</p>
        </div>
        <div className="ml-auto flex items-center gap-1.5 text-xs text-violet-400 bg-violet-500/10 border border-violet-500/20 px-3 py-1.5 rounded-full font-medium">
          <Sparkles size={12} /> {items.length} templates
        </div>
      </div>

      {/* Category filter */}
      {categories.length > 0 && (
        <div className="flex gap-2 mb-6 animate-fade-in">
          <button
            onClick={() => setSelectedCat('')}
            className={clsx(
              'px-4 py-2 text-sm rounded-xl font-medium transition-all border',
              !selectedCat ? 'bg-violet-600 text-white border-violet-500 shadow-sm' : 'bg-zinc-900/50 text-zinc-500 border-white/5 hover:text-zinc-300 hover:border-white/10'
            )}
          >
            All
          </button>
          {categories.map((c) => (
            <button
              key={c}
              onClick={() => setSelectedCat(c)}
              className={clsx(
                'px-4 py-2 text-sm rounded-xl font-medium transition-all capitalize border',
                selectedCat === c ? 'bg-violet-600 text-white border-violet-500 shadow-sm' : 'bg-zinc-900/50 text-zinc-500 border-white/5 hover:text-zinc-300 hover:border-white/10'
              )}
            >
              {c.replace('-', ' ')}
            </button>
          ))}
        </div>
      )}

      {loading && (
        <div className="flex items-center justify-center h-48">
          <div className="w-10 h-10 border-2 border-violet-500 border-t-transparent rounded-full animate-spin" />
        </div>
      )}

      {!loading && filtered.length === 0 && (
        <div className="text-center py-20 animate-fade-in">
          <div className="w-16 h-16 bg-zinc-800 rounded-2xl flex items-center justify-center mx-auto mb-4">
            <BookTemplate size={28} className="text-zinc-600" />
          </div>
          <h3 className="text-lg font-semibold text-white mb-2">No templates found</h3>
          <p className="text-sm text-zinc-500">Templates will appear here as workflows are published</p>
        </div>
      )}

      {!loading && (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {filtered.map((t, i) => {
            const nodeCount = t.canvas_data?.nodes?.length || 0;
            const hitlCount = t.canvas_data?.nodes?.filter((n) => n.data.requiresApproval).length || 0;
            const aiCount = t.canvas_data?.nodes?.filter((n) => ['ai_action', 'ai_decision', 'ai_transform'].includes(n.data.type)).length || 0;
            const catColor = CATEGORY_COLORS[t.template_category] || 'bg-zinc-500/10 text-zinc-400 border-zinc-500/20';

            return (
              <div
                key={t.id}
                className="group bg-zinc-900/50 border border-white/5 rounded-2xl p-6 hover:border-violet-500/20 hover:shadow-lg hover:shadow-violet-600/5 transition-all animate-fade-in-up"
                style={{ animationDelay: `${i * 60}ms` }}
              >
                <div className="mb-4">
                  <span className={clsx('text-[10px] font-semibold px-2 py-1 rounded-full capitalize border', catColor)}>
                    {t.template_category.replace('-', ' ')}
                  </span>
                </div>
                <h3 className="text-base font-bold text-white mb-2 group-hover:text-violet-300 transition-colors">{t.name}</h3>
                <p className="text-sm text-zinc-500 line-clamp-3 mb-5 leading-relaxed">{t.description}</p>

                <div className="flex items-center gap-3 text-[11px] text-zinc-600 mb-5">
                  <span className="flex items-center gap-1"><GitBranch size={11} /> {nodeCount} nodes</span>
                  {aiCount > 0 && <span className="flex items-center gap-1 text-indigo-400"><Bot size={11} /> {aiCount} AI</span>}
                  {hitlCount > 0 && <span className="flex items-center gap-1 text-amber-400"><Shield size={11} /> {hitlCount}</span>}
                  <span className="flex items-center gap-1"><DollarSign size={11} /> ~${(aiCount * 0.01).toFixed(2)}/run</span>
                </div>

                <button
                  onClick={() => handleClone(t.id)}
                  disabled={cloning === t.id}
                  className="w-full flex items-center justify-center gap-2 bg-gradient-to-r from-violet-600 to-indigo-600 text-white py-2.5 rounded-xl text-sm font-semibold hover:shadow-lg hover:shadow-violet-600/25 transition-all disabled:opacity-50"
                >
                  <Copy size={14} />
                  {cloning === t.id ? 'Cloning...' : 'Use Template'}
                </button>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
