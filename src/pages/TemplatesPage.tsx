import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { BookTemplate, GitBranch, Shield, DollarSign, Copy } from 'lucide-react';
import { templates as tmplApi, type TemplateOut } from '../api/client';

export default function TemplatesPage() {
  const [items, setItems] = useState<TemplateOut[]>([]);
  const [categories, setCategories] = useState<string[]>([]);
  const [selectedCat, setSelectedCat] = useState('');
  const [loading, setLoading] = useState(true);
  const navigate = useNavigate();

  useEffect(() => {
    Promise.all([tmplApi.list(), tmplApi.categories()])
      .then(([t, c]) => {
        setItems(t);
        setCategories(c);
      })
      .finally(() => setLoading(false));
  }, []);

  const filtered = selectedCat ? items.filter((t) => t.template_category === selectedCat) : items;

  const handleClone = async (id: string) => {
    const wf = await tmplApi.clone(id);
    navigate(`/workflows/${wf.id}`);
  };

  return (
    <div className="p-6 max-w-7xl mx-auto">
      {/* Header */}
      <div className="flex items-center gap-3 mb-6">
        <div className="p-2 bg-purple-100 rounded-lg">
          <BookTemplate size={20} className="text-purple-600" />
        </div>
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Template Library</h1>
          <p className="text-sm text-slate-500">Start from proven workflows — customize for your use case</p>
        </div>
      </div>

      {/* Category filter */}
      {categories.length > 0 && (
        <div className="flex gap-2 mb-6">
          <button
            onClick={() => setSelectedCat('')}
            className={`px-3 py-1.5 text-sm rounded-lg font-medium transition-colors ${
              !selectedCat ? 'bg-indigo-600 text-white' : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
            }`}
          >
            All
          </button>
          {categories.map((c) => (
            <button
              key={c}
              onClick={() => setSelectedCat(c)}
              className={`px-3 py-1.5 text-sm rounded-lg font-medium transition-colors capitalize ${
                selectedCat === c ? 'bg-indigo-600 text-white' : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
              }`}
            >
              {c.replace('-', ' ')}
            </button>
          ))}
        </div>
      )}

      {loading && (
        <div className="flex items-center justify-center h-48">
          <div className="animate-spin w-8 h-8 border-4 border-indigo-600 border-t-transparent rounded-full" />
        </div>
      )}

      {!loading && filtered.length === 0 && (
        <div className="text-center py-16">
          <BookTemplate size={48} className="text-slate-300 mx-auto mb-4" />
          <h3 className="text-lg font-medium text-slate-700">No templates yet</h3>
          <p className="text-sm text-slate-500">Templates will appear here as you publish workflows</p>
        </div>
      )}

      {!loading && (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {filtered.map((t) => {
            const nodeCount = t.canvas_data?.nodes?.length || 0;
            const hitlCount = t.canvas_data?.nodes?.filter((n) => n.data.requiresApproval).length || 0;
            return (
              <div key={t.id} className="bg-white rounded-xl border border-slate-200 p-5 hover:shadow-md transition-shadow">
                <div className="mb-3">
                  <span className="text-xs bg-purple-100 text-purple-700 px-2 py-1 rounded-full font-medium capitalize">
                    {t.template_category.replace('-', ' ')}
                  </span>
                </div>
                <h3 className="font-semibold text-slate-900 mb-2">{t.name}</h3>
                <p className="text-sm text-slate-500 line-clamp-3 mb-4">{t.description}</p>

                <div className="flex items-center gap-4 text-xs text-slate-500 mb-4">
                  <span className="flex items-center gap-1">
                    <GitBranch size={12} /> {nodeCount} nodes
                  </span>
                  {hitlCount > 0 && (
                    <span className="flex items-center gap-1 text-amber-600">
                      <Shield size={12} /> {hitlCount} approvals
                    </span>
                  )}
                  <span className="flex items-center gap-1">
                    <DollarSign size={12} /> ~${(nodeCount * 0.01).toFixed(2)}/run
                  </span>
                </div>

                <button
                  onClick={() => handleClone(t.id)}
                  className="w-full flex items-center justify-center gap-2 bg-indigo-600 text-white py-2 rounded-lg text-sm font-medium hover:bg-indigo-700 transition-colors"
                >
                  <Copy size={14} />
                  Use Template
                </button>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
