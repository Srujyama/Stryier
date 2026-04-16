import { useEffect, useState, useCallback, useRef } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import {
  ArrowLeft, Save, Loader2, Plus, X, GripVertical, Copy, Check, Download,
  Settings, Hammer, Share2, Eye, ChevronDown, ChevronRight, ToggleLeft, ToggleRight,
  AlertCircle, FileText,
} from 'lucide-react';
import { QRCodeSVG } from 'qrcode.react';
import { guardDemo } from '../lib/demoGuard';
import { authedFetch as apiFetch } from '../lib/authedFetch';
import { Button } from '../components/ui/button';
import { Card } from '../components/ui/card';
import { Badge } from '../components/ui/badge';
import { Input } from '../components/ui/input';
import { Textarea } from '../components/ui/textarea';

// ── Types ──

interface FormField {
  id: string;
  label: string;
  type: string;
  required: boolean;
  placeholder: string;
  options: string;
}

interface FormData {
  id: string;
  name: string;
  description: string;
  slug: string;
  is_active: boolean;
  submission_count: number;
  fields: FormField[];
  primary_color: string;
  submit_text: string;
  success_message: string;
  connected_table_id: string;
  connected_workflow_id: string;
  created_at: string;
  updated_at: string;
}

interface Submission {
  id: string;
  data: Record<string, unknown>;
  visitor_info: Record<string, unknown>;
  created_at: string;
}

interface TableItem { id: string; name: string; }
interface WorkflowItem { id: string; name: string; }

// ── API helper ──

const backendUrl = import.meta.env.VITE_BACKEND_URL || 'https://stryda.ai';

// ── Field type config ──

const FIELD_TYPES = [
  { value: 'text', label: 'Text' },
  { value: 'email', label: 'Email' },
  { value: 'number', label: 'Number' },
  { value: 'textarea', label: 'Textarea' },
  { value: 'select', label: 'Select' },
  { value: 'checkbox', label: 'Checkbox' },
  { value: 'date', label: 'Date' },
  { value: 'file', label: 'File' },
  { value: 'url', label: 'URL' },
  { value: 'phone', label: 'Phone' },
];

type Tab = 'build' | 'settings' | 'share';

const TABS: { key: Tab; label: string; icon: typeof Settings }[] = [
  { key: 'build', label: 'Build', icon: Hammer },
  { key: 'settings', label: 'Settings', icon: Settings },
  { key: 'share', label: 'Share', icon: Share2 },
];

function newFieldId() {
  return 'fld_' + Math.random().toString(36).slice(2, 10);
}

function getContrastText(hex: string): string {
  const r = parseInt(hex.slice(1, 3), 16);
  const g = parseInt(hex.slice(3, 5), 16);
  const b = parseInt(hex.slice(5, 7), 16);
  const luminance = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
  return luminance > 0.5 ? '#000000' : '#ffffff';
}

// ── Component ──

export default function FormBuilderPage() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();

  const [form, setForm] = useState<FormData | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [activeTab, setActiveTab] = useState<Tab>('build');
  const [toast, setToast] = useState<{ type: 'success' | 'error'; message: string } | null>(null);
  const [copiedUrl, setCopiedUrl] = useState(false);
  const [copiedEmbed, setCopiedEmbed] = useState(false);

  // Build tab state
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [fields, setFields] = useState<FormField[]>([]);

  // Settings tab state
  const [primaryColor, setPrimaryColor] = useState('#3B82F6');
  const [submitText, setSubmitText] = useState('Submit');
  const [successMessage, setSuccessMessage] = useState('Thank you for your submission!');
  const [connectedTableId, setConnectedTableId] = useState('');
  const [connectedWorkflowId, setConnectedWorkflowId] = useState('');
  const [isActive, setIsActive] = useState(true);

  // Settings tab data
  const [tables, setTables] = useState<TableItem[]>([]);
  const [workflows, setWorkflows] = useState<WorkflowItem[]>([]);

  // Share tab state
  const [submissions, setSubmissions] = useState<Submission[]>([]);
  const [submissionCount, setSubmissionCount] = useState(0);
  const [expandedSubmission, setExpandedSubmission] = useState<string | null>(null);

  // Drag state
  const [dragIndex, setDragIndex] = useState<number | null>(null);

  const toastTimerRef = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => { if (toastTimerRef.current) clearTimeout(toastTimerRef.current); }, []);
  const showToast = useCallback((type: 'success' | 'error', message: string) => {
    setToast({ type, message });
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    toastTimerRef.current = setTimeout(() => setToast(null), 3000);
  }, []);

  // Load form
  const fetchForm = useCallback(() => {
    if (!id) return;
    setLoading(true);
    setLoadError(null);
    apiFetch<FormData>(`/api/forms/${id}`)
      .then((f) => {
        setForm(f);
        setName(f.name);
        setDescription(f.description);
        setFields(f.fields || []);
        setPrimaryColor(f.primary_color || '#3B82F6');
        setSubmitText(f.submit_text || 'Submit');
        setSuccessMessage(f.success_message || 'Thank you for your submission!');
        setConnectedTableId(f.connected_table_id || '');
        setConnectedWorkflowId(f.connected_workflow_id || '');
        setIsActive(f.is_active);
        setSubmissionCount(f.submission_count || 0);
      })
      .catch((e) => {
        setLoadError((e as Error).message || 'Failed to load form');
      })
      .finally(() => setLoading(false));
  }, [id]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => { fetchForm(); }, [fetchForm]);

  // Load tables and workflows for settings
  useEffect(() => {
    apiFetch<TableItem[] | { tables: TableItem[] }>('/api/tables').then(data => setTables(Array.isArray(data) ? data : data.tables ?? [])).catch((e) => {
      if (import.meta.env.DEV) console.error('[FormBuilder] tables:', e);
      setTables([]);
      showToast('error', 'Failed to load tables for connection');
    });
    apiFetch<WorkflowItem[] | { items: WorkflowItem[] }>('/api/workflows').then((data) => { const wfs = Array.isArray(data) ? data : data.items ?? []; setWorkflows(wfs.map(w => ({ id: w.id, name: w.name }))); }).catch((e) => {
      if (import.meta.env.DEV) console.error('[FormBuilder] workflows:', e);
      setWorkflows([]);
      showToast('error', 'Failed to load workflows for connection');
    });
  }, [showToast]);

  // Load submissions when share tab opens
  useEffect(() => {
    if (activeTab !== 'share' || !id) return;
    apiFetch<{ submissions: Submission[]; total: number }>(`/api/forms/${id}/submissions?limit=20`)
      .then((res) => {
        setSubmissions(res.submissions);
        setSubmissionCount(res.total);
      })
      .catch((e) => {
        if (import.meta.env.DEV) console.error('[FormBuilder] submissions:', e);
        setSubmissions([]);
        showToast('error', 'Failed to load submissions');
      });
  }, [activeTab, id, showToast]);

  // Save handlers
  const handleSaveBuild = async () => {
    if (!guardDemo('save forms')) return;
    if (!id || saving) return;
    setSaving(true);
    try {
      const updated = await apiFetch<FormData>(`/api/forms/${id}`, {
        method: 'PUT',
        body: JSON.stringify({ name, description, fields }),
      });
      setForm(updated);
      showToast('success', 'Form saved');
    } catch (e) {
      showToast('error', `Save failed: ${(e as Error).message}`);
    } finally {
      setSaving(false);
    }
  };

  const handleSaveSettings = async () => {
    if (!guardDemo('save forms')) return;
    if (!id || saving) return;
    setSaving(true);
    try {
      const updated = await apiFetch<FormData>(`/api/forms/${id}`, {
        method: 'PUT',
        body: JSON.stringify({
          primary_color: primaryColor,
          submit_text: submitText,
          success_message: successMessage,
          connected_table_id: connectedTableId,
          connected_workflow_id: connectedWorkflowId,
          is_active: isActive,
        }),
      });
      setForm(updated);
      showToast('success', 'Settings saved');
    } catch (e) {
      showToast('error', `Save failed: ${(e as Error).message}`);
    } finally {
      setSaving(false);
    }
  };

  // Field manipulation
  const addField = () => {
    setFields([...fields, {
      id: newFieldId(),
      label: 'New Field',
      type: 'text',
      required: false,
      placeholder: '',
      options: '',
    }]);
  };

  const updateField = (idx: number, patch: Partial<FormField>) => {
    setFields(fields.map((f, i) => i === idx ? { ...f, ...patch } : f));
  };

  const removeField = (idx: number) => {
    setFields(fields.filter((_, i) => i !== idx));
  };

  // Drag-to-reorder
  const handleDragStart = (idx: number) => setDragIndex(idx);
  const handleDragOver = (e: React.DragEvent, idx: number) => {
    e.preventDefault();
    if (dragIndex === null || dragIndex === idx) return;
    if (dragIndex < 0 || dragIndex >= fields.length) { setDragIndex(null); return; }
    const newFields = [...fields];
    const [moved] = newFields.splice(dragIndex, 1);
    if (!moved) { setDragIndex(null); return; }
    newFields.splice(idx, 0, moved);
    setFields(newFields);
    setDragIndex(idx);
  };
  const handleDragEnd = () => setDragIndex(null);

  // Copy helpers
  const formPageUrl = form ? `${backendUrl}/api/f/${form.slug}` : '';
  const embedCode = form ? `<iframe src="${formPageUrl}" width="100%" height="600" frameborder="0"></iframe>` : '';

  const copyToClipboard = (text: string, type: 'url' | 'embed') => {
    navigator.clipboard.writeText(text).catch(() => {
      showToast('error', 'Failed to copy to clipboard');
      return;
    });
    if (type === 'url') { setCopiedUrl(true); setTimeout(() => setCopiedUrl(false), 2000); }
    else { setCopiedEmbed(true); setTimeout(() => setCopiedEmbed(false), 2000); }
  };

  const handleExportSubmissions = () => {
    if (submissions.length === 0) return;
    const esc = (v: unknown) => {
      const s = String(v ?? '');
      return s.includes(',') || s.includes('"') || s.includes('\n') ? `"${s.replace(/"/g, '""')}"` : s;
    };
    // Collect all unique keys across submissions
    const allKeys = Array.from(new Set(submissions.flatMap(s => Object.keys(s.data || {}))));
    const headers = ['submitted_at', ...allKeys];
    const rows = submissions.map(s =>
      [esc(new Date(s.created_at).toLocaleString()), ...allKeys.map(k => esc((s.data || {})[k]))].join(',')
    );
    const csv = [headers.map(esc).join(','), ...rows].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${name || 'form'}-submissions-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  if (loadError) {
    return (
      <div className="min-h-screen bg-background flex items-center justify-center">
        <div className="text-center max-w-sm mx-4">
          <AlertCircle size={32} className="text-destructive mx-auto mb-4" aria-hidden="true" />
          <h2 className="text-lg font-semibold mb-2">Failed to load form</h2>
          <p className="text-sm text-muted-foreground mb-6">{loadError}</p>
          <div className="flex justify-center gap-3">
            <Button onClick={fetchForm}>Try again</Button>
            <Button variant="outline" onClick={() => navigate('/forms')}>
              <ArrowLeft size={14} className="mr-1.5" aria-hidden="true" /> Back to Forms
            </Button>
          </div>
        </div>
      </div>
    );
  }

  if (loading || !form) {
    return (
      <div className="min-h-screen bg-background">
        {/* Skeleton header */}
        <div className="bg-card border-b border-border px-6 py-3 flex items-center gap-4">
          <div className="w-8 h-8 rounded-lg bg-muted animate-pulse" />
          <div className="flex-1 space-y-1.5">
            <div className="h-4 w-40 bg-muted animate-pulse rounded" />
            <div className="h-3 w-24 bg-muted animate-pulse rounded" />
          </div>
          <div className="h-6 w-16 bg-muted animate-pulse rounded-full" />
        </div>
        {/* Skeleton tabs */}
        <div className="border-b border-border bg-card">
          <div className="max-w-6xl mx-auto px-6 flex gap-4 py-3">
            {Array.from({ length: 4 }).map((_, i) => (
              <div key={i} className="h-5 w-20 bg-muted animate-pulse rounded" />
            ))}
          </div>
        </div>
        {/* Skeleton content: 2-column layout */}
        <div className="max-w-6xl mx-auto px-6 py-8">
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-8">
            <div className="space-y-4">
              {Array.from({ length: 3 }).map((_, i) => (
                <div key={i} className="rounded-xl border p-4 space-y-3">
                  <div className="flex items-center gap-3">
                    <div className="w-8 h-8 rounded bg-muted animate-pulse" />
                    <div className="h-4 w-32 bg-muted animate-pulse rounded" />
                  </div>
                  <div className="h-9 w-full bg-muted animate-pulse rounded-lg" />
                </div>
              ))}
            </div>
            <div className="rounded-xl border p-6 space-y-4">
              <div className="h-6 w-32 bg-muted animate-pulse rounded mx-auto" />
              <div className="space-y-3">
                {Array.from({ length: 3 }).map((_, i) => (
                  <div key={i} className="h-10 w-full bg-muted animate-pulse rounded-lg" />
                ))}
              </div>
              <div className="h-10 w-full bg-muted animate-pulse rounded-lg" />
            </div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-background">
      {/* Header */}
      <div className="bg-card border-b border-border px-6 py-3 flex items-center gap-4 sticky top-0 z-40">
        <button onClick={() => navigate('/forms')} aria-label="Back to forms" className="p-1.5 hover:bg-accent rounded-lg text-muted-foreground hover:text-foreground transition-colors">
          <ArrowLeft size={18} aria-hidden="true" />
        </button>

        <div className="flex-1 min-w-0">
          <h1 className="text-base font-semibold truncate">{form.name}</h1>
          <p className="text-[11px] text-muted-foreground">{form.slug}</p>
        </div>

        {/* Toast */}
        {toast && (
          <div role="alert" className={`flex items-center gap-2 px-3 py-1.5 rounded-lg text-xs font-medium animate-fade-in ${
            toast.type === 'error' ? 'bg-destructive/10 border border-destructive/20 text-destructive' : 'bg-primary/10 border border-primary/20 text-primary'
          }`}>
            {toast.type === 'error' ? <X size={12} aria-hidden="true" /> : <Check size={12} aria-hidden="true" />}
            {toast.message}
          </div>
        )}

        <Badge variant={isActive ? 'success' : 'secondary'}>{isActive ? 'Active' : 'Inactive'}</Badge>
      </div>

      {/* Tab bar */}
      <div className="border-b border-border bg-card">
        <div className="max-w-6xl mx-auto px-6 flex gap-0" role="tablist" aria-label="Form builder tabs">
          {TABS.map(tab => {
            const Icon = tab.icon;
            return (
              <button
                key={tab.key}
                role="tab"
                aria-selected={activeTab === tab.key}
                onClick={() => setActiveTab(tab.key)}
                className={`flex items-center gap-2 px-5 py-3 text-sm font-medium border-b-2 transition-colors ${
                  activeTab === tab.key
                    ? 'text-primary border-primary'
                    : 'text-muted-foreground border-transparent hover:text-foreground hover:border-border'
                }`}
              >
                <Icon size={14} aria-hidden="true" />
                {tab.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Tab content */}
      <div className="max-w-6xl mx-auto px-6 py-8">
        {/* ══════════════════════════════════════════════ */}
        {/* BUILD TAB                                      */}
        {/* ══════════════════════════════════════════════ */}
        {activeTab === 'build' && (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-8">
            {/* Left: Builder */}
            <div className="space-y-6">
              <div className="space-y-4">
                <div>
                  <label className="block text-xs font-medium text-muted-foreground uppercase tracking-wider mb-1.5">Form Name</label>
                  <Input value={name} onChange={e => setName(e.target.value)} placeholder="e.g. Customer Feedback, Bug Report, Contact Us" />
                </div>
                <div>
                  <label className="block text-xs font-medium text-muted-foreground uppercase tracking-wider mb-1.5">Description</label>
                  <Textarea value={description} onChange={e => setDescription(e.target.value)} placeholder="Describe what this form is for..." rows={2} />
                </div>
              </div>

              {/* Fields */}
              <div>
                <div className="flex items-center justify-between mb-3">
                  <label className="text-xs font-medium text-muted-foreground uppercase tracking-wider">Fields</label>
                  <span className="text-xs text-muted-foreground">{fields.length} field{fields.length !== 1 ? 's' : ''}</span>
                </div>

                <div className="space-y-3">
                  {fields.map((field, idx) => (
                    <div
                      key={field.id}
                      draggable
                      onDragStart={() => handleDragStart(idx)}
                      onDragOver={(e) => handleDragOver(e, idx)}
                      onDragEnd={handleDragEnd}
                      className={`border border-border rounded-lg p-4 bg-card transition-all ${
                        dragIndex === idx ? 'opacity-50 border-primary' : ''
                      }`}
                    >
                      <div className="flex items-start gap-3">
                        <div className="cursor-grab active:cursor-grabbing mt-2 text-muted-foreground hover:text-foreground" aria-label={`Drag to reorder field ${field.label}`} role="button" tabIndex={0} onKeyDown={(e: React.KeyboardEvent) => { if (e.key === 'ArrowUp' && idx > 0) { e.preventDefault(); const newFields = [...fields]; [newFields[idx - 1], newFields[idx]] = [newFields[idx], newFields[idx - 1]]; setFields(newFields); } else if (e.key === 'ArrowDown' && idx < fields.length - 1) { e.preventDefault(); const newFields = [...fields]; [newFields[idx + 1], newFields[idx]] = [newFields[idx], newFields[idx + 1]]; setFields(newFields); } }}>
                          <GripVertical size={14} aria-hidden="true" />
                        </div>
                        <div className="flex-1 space-y-3">
                          <div className="grid grid-cols-2 gap-3">
                            <div>
                              <label className="block text-[10px] text-muted-foreground mb-1">Label</label>
                              <Input
                                value={field.label}
                                onChange={e => updateField(idx, { label: e.target.value })}
                                placeholder="Field label"
                                className="text-sm"
                              />
                            </div>
                            <div>
                              <label className="block text-[10px] text-muted-foreground mb-1">Type</label>
                              <select
                                value={field.type}
                                onChange={e => updateField(idx, { type: e.target.value })}
                                aria-label={`Field type for ${field.label}`}
                                className="w-full h-9 px-3 bg-background border border-border rounded-md text-sm text-foreground focus:ring-2 focus:ring-ring outline-none"
                              >
                                {FIELD_TYPES.map(ft => (
                                  <option key={ft.value} value={ft.value}>{ft.label}</option>
                                ))}
                              </select>
                            </div>
                          </div>

                          <div className="grid grid-cols-2 gap-3">
                            <div>
                              <label className="block text-[10px] text-muted-foreground mb-1">Placeholder</label>
                              <Input
                                value={field.placeholder}
                                onChange={e => updateField(idx, { placeholder: e.target.value })}
                                placeholder="Placeholder text"
                                className="text-sm"
                              />
                            </div>
                            <div className="flex items-end">
                              <button
                                onClick={() => updateField(idx, { required: !field.required })}
                                aria-pressed={field.required}
                                aria-label={`${field.label} required: ${field.required ? 'yes' : 'no'}`}
                                className={`flex items-center gap-2 px-3 py-2 rounded-md text-xs font-medium transition-colors ${
                                  field.required
                                    ? 'bg-primary/10 text-primary border border-primary/20'
                                    : 'bg-muted text-muted-foreground border border-border'
                                }`}
                              >
                                {field.required ? <ToggleRight size={14} aria-hidden="true" /> : <ToggleLeft size={14} aria-hidden="true" />}
                                Required
                              </button>
                            </div>
                          </div>

                          {field.type === 'select' && (
                            <div>
                              <label className="block text-[10px] text-muted-foreground mb-1">Options (one per line)</label>
                              <Textarea
                                value={field.options}
                                onChange={e => updateField(idx, { options: e.target.value })}
                                placeholder={"Option 1\nOption 2\nOption 3"}
                                rows={3}
                                className="text-sm"
                              />
                            </div>
                          )}
                        </div>

                        <button
                          onClick={() => removeField(idx)}
                          aria-label={`Remove field ${field.label}`}
                          className="p-1.5 hover:bg-destructive/10 rounded-lg text-muted-foreground hover:text-destructive transition-colors mt-1"
                        >
                          <X size={14} aria-hidden="true" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>

                <Button variant="outline" onClick={addField} className="w-full mt-4 border-dashed">
                  <Plus size={14} aria-hidden="true" /> Add Field
                </Button>
              </div>

              <Button onClick={handleSaveBuild} disabled={saving} className="w-full bg-primary hover:bg-primary/90">
                {saving ? <><Loader2 size={14} className="animate-spin" aria-hidden="true" /> Saving...</> : <><Save size={14} aria-hidden="true" /> Save Form</>}
              </Button>
            </div>

            {/* Right: Live Preview */}
            <div className="lg:sticky lg:top-24 lg:self-start">
              <div className="flex items-center gap-2 mb-3">
                <Eye size={14} className="text-muted-foreground" aria-hidden="true" />
                <span className="text-xs font-medium text-muted-foreground uppercase tracking-wider">Live Preview</span>
              </div>
              <Card className="overflow-hidden">
                <div className="p-6 border-b border-border" style={{ backgroundColor: primaryColor + '10' }}>
                  <h2 className="text-lg font-semibold" style={{ color: primaryColor }}>{name || 'Untitled Form'}</h2>
                  {description && <p className="text-sm text-muted-foreground mt-1">{description}</p>}
                </div>
                <div className="p-6 space-y-4">
                  {fields.length === 0 && (
                    <p className="text-sm text-muted-foreground text-center py-8">Add fields to see a preview</p>
                  )}
                  {fields.map((field) => (
                    <div key={field.id}>
                      <label className="block text-sm font-medium mb-1.5">
                        {field.label}
                        {field.required && <span className="text-red-400 ml-0.5">*</span>}
                      </label>
                      {field.type === 'textarea' ? (
                        <textarea
                          placeholder={field.placeholder}
                          rows={3}
                          disabled
                          className="w-full px-3 py-2 bg-muted/50 border border-border rounded-md text-sm text-muted-foreground resize-none"
                        />
                      ) : field.type === 'select' ? (
                        <select disabled className="w-full h-9 px-3 bg-muted/50 border border-border rounded-md text-sm text-muted-foreground">
                          <option value="">Select an option...</option>
                          {field.options?.split('\n').filter(Boolean).map((opt, i) => (
                            <option key={i}>{opt.trim()}</option>
                          ))}
                        </select>
                      ) : field.type === 'checkbox' ? (
                        <label className="flex items-center gap-2">
                          <input type="checkbox" disabled className="rounded border-border" />
                          <span className="text-sm text-muted-foreground">{field.placeholder || field.label}</span>
                        </label>
                      ) : (
                        <input
                          type={field.type === 'email' ? 'email' : field.type === 'number' ? 'number' : field.type === 'date' ? 'date' : field.type === 'url' ? 'url' : field.type === 'phone' ? 'tel' : 'text'}
                          placeholder={field.placeholder}
                          disabled
                          className="w-full h-9 px-3 bg-muted/50 border border-border rounded-md text-sm text-muted-foreground"
                        />
                      )}
                    </div>
                  ))}
                  {fields.length > 0 && (
                    <button
                      disabled
                      className="w-full py-2.5 rounded-lg text-sm font-semibold transition-colors"
                      style={{ backgroundColor: primaryColor, color: getContrastText(primaryColor) }}
                    >
                      {submitText || 'Submit'}
                    </button>
                  )}
                </div>
              </Card>
            </div>
          </div>
        )}

        {/* ══════════════════════════════════════════════ */}
        {/* SETTINGS TAB                                   */}
        {/* ══════════════════════════════════════════════ */}
        {activeTab === 'settings' && (
          <div className="max-w-xl space-y-8">
            {/* Appearance */}
            <div>
              <h3 className="text-sm font-semibold mb-4">Appearance</h3>
              <div className="space-y-4">
                <div>
                  <label className="block text-xs font-medium text-muted-foreground uppercase tracking-wider mb-1.5">Primary Color</label>
                  <div className="flex items-center gap-3">
                    <input
                      type="color"
                      value={primaryColor}
                      onChange={e => setPrimaryColor(e.target.value)}
                      aria-label="Primary color picker"
                      className="w-10 h-10 rounded-lg border border-border cursor-pointer bg-transparent"
                    />
                    <Input value={primaryColor} onChange={e => setPrimaryColor(e.target.value)} placeholder="#3B82F6" className="font-mono w-32" />
                  </div>
                </div>
                <div>
                  <label className="block text-xs font-medium text-muted-foreground uppercase tracking-wider mb-1.5">Submit Button Text</label>
                  <Input value={submitText} onChange={e => setSubmitText(e.target.value)} placeholder="Submit" />
                </div>
                <div>
                  <label className="block text-xs font-medium text-muted-foreground uppercase tracking-wider mb-1.5">Success Message</label>
                  <Textarea value={successMessage} onChange={e => setSuccessMessage(e.target.value)} placeholder="Thank you for your submission!" rows={2} />
                </div>
              </div>
            </div>

            {/* Connections */}
            <div>
              <h3 className="text-sm font-semibold mb-4">Connections</h3>
              <div className="space-y-4">
                <div>
                  <label className="block text-xs font-medium text-muted-foreground uppercase tracking-wider mb-1.5">Connect to Table</label>
                  <select
                    value={connectedTableId}
                    onChange={e => setConnectedTableId(e.target.value)}
                    aria-label="Connect to table"
                    className="w-full h-9 px-3 bg-background border border-border rounded-md text-sm text-foreground focus:ring-2 focus:ring-ring outline-none"
                  >
                    <option value="">None</option>
                    {tables.map(t => (
                      <option key={t.id} value={t.id}>{t.name}</option>
                    ))}
                  </select>
                  <p className="text-[10px] text-muted-foreground mt-1">Submissions will be saved as rows in this table</p>
                </div>
                <div>
                  <label className="block text-xs font-medium text-muted-foreground uppercase tracking-wider mb-1.5">Connect to Workflow</label>
                  <select
                    value={connectedWorkflowId}
                    onChange={e => setConnectedWorkflowId(e.target.value)}
                    aria-label="Connect to workflow"
                    className="w-full h-9 px-3 bg-background border border-border rounded-md text-sm text-foreground focus:ring-2 focus:ring-ring outline-none"
                  >
                    <option value="">None</option>
                    {workflows.map(w => (
                      <option key={w.id} value={w.id}>{w.name}</option>
                    ))}
                  </select>
                  <p className="text-[10px] text-muted-foreground mt-1">This workflow will run on every form submission</p>
                </div>
              </div>
            </div>

            {/* Status */}
            <div>
              <h3 className="text-sm font-semibold mb-4">Status</h3>
              <button
                onClick={() => setIsActive(!isActive)}
                aria-pressed={isActive}
                aria-label={`Form status: ${isActive ? 'active' : 'inactive'}`}
                className={`flex items-center gap-3 px-4 py-3 rounded-lg border transition-colors w-full ${
                  isActive
                    ? 'bg-primary/5 border-primary/20 text-primary'
                    : 'bg-muted/50 border-border text-muted-foreground'
                }`}
              >
                {isActive ? <ToggleRight size={20} aria-hidden="true" /> : <ToggleLeft size={20} aria-hidden="true" />}
                <div className="text-left">
                  <p className="text-sm font-medium">{isActive ? 'Active' : 'Inactive'}</p>
                  <p className="text-[10px] opacity-70">{isActive ? 'Form is live and accepting submissions' : 'Form is paused and not accepting submissions'}</p>
                </div>
              </button>
            </div>

            <Button onClick={handleSaveSettings} disabled={saving} className="w-full bg-primary hover:bg-primary/90">
              {saving ? <><Loader2 size={14} className="animate-spin" aria-hidden="true" /> Saving...</> : <><Save size={14} aria-hidden="true" /> Save Settings</>}
            </Button>
          </div>
        )}

        {/* ══════════════════════════════════════════════ */}
        {/* SHARE TAB                                      */}
        {/* ══════════════════════════════════════════════ */}
        {activeTab === 'share' && (
          <div className="max-w-2xl space-y-8">
            {/* Public URL */}
            <div>
              <h3 className="text-sm font-semibold mb-3">Public Form URL</h3>
              <div className="flex items-center gap-2">
                <code className="flex-1 px-3 py-2 bg-muted rounded-lg text-sm text-foreground font-mono truncate border border-border">
                  {formPageUrl}
                </code>
                <Button variant="outline" size="sm" onClick={() => copyToClipboard(formPageUrl, 'url')} aria-label="Copy form URL">
                  {copiedUrl ? <Check size={14} className="text-primary" aria-hidden="true" /> : <Copy size={14} aria-hidden="true" />}
                  {copiedUrl ? 'Copied' : 'Copy'}
                </Button>
              </div>
            </div>

            {/* Embed code */}
            <div>
              <h3 className="text-sm font-semibold mb-3">Embed Code</h3>
              <div className="relative">
                <pre className="px-4 py-3 bg-muted rounded-lg text-xs text-foreground font-mono overflow-x-auto border border-border whitespace-pre-wrap break-all">
                  {embedCode}
                </pre>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => copyToClipboard(embedCode, 'embed')}
                  aria-label="Copy embed code"
                  className="absolute top-2 right-2"
                >
                  {copiedEmbed ? <Check size={14} className="text-primary" aria-hidden="true" /> : <Copy size={14} aria-hidden="true" />}
                </Button>
              </div>
            </div>

            {/* QR Code */}
            <div>
              <h3 className="text-sm font-semibold mb-3">QR Code</h3>
              <div className="w-44 h-44 bg-muted border border-border rounded-lg flex items-center justify-center p-3">
                <QRCodeSVG
                  value={formPageUrl}
                  size={160}
                  bgColor="transparent"
                  fgColor="currentColor"
                  level="M"
                />
              </div>
            </div>

            {/* Submission stats */}
            <div>
              <div className="flex items-center justify-between mb-3">
                <h3 className="text-sm font-semibold">Submissions</h3>
                {submissions.length > 0 && (
                  <Button variant="outline" size="sm" onClick={handleExportSubmissions} className="gap-1.5">
                    <Download size={12} aria-hidden="true" /> Export CSV
                  </Button>
                )}
              </div>
              <div className="flex items-center gap-6 mb-6">
                <div className="bg-primary/10 border border-primary/20 rounded-xl px-5 py-4">
                  <p className="text-2xl font-bold text-primary">{submissionCount}</p>
                  <p className="text-[10px] text-muted-foreground uppercase tracking-wider">Total Submissions</p>
                </div>
              </div>

              {/* Recent submissions */}
              {submissions.length > 0 ? (
                <div className="space-y-2">
                  <p className="text-xs font-medium text-muted-foreground uppercase tracking-wider">Recent Submissions</p>
                  {submissions.map((sub) => (
                    <div key={sub.id} className="border border-border rounded-lg overflow-hidden">
                      <button
                        onClick={() => setExpandedSubmission(expandedSubmission === sub.id ? null : sub.id)}
                        aria-expanded={expandedSubmission === sub.id}
                        aria-label={`Submission from ${new Date(sub.created_at).toLocaleString()}`}
                        className="w-full flex items-center justify-between px-4 py-3 text-left hover:bg-accent/50 transition-colors"
                      >
                        <div className="flex items-center gap-3">
                          {expandedSubmission === sub.id ? <ChevronDown size={12} aria-hidden="true" /> : <ChevronRight size={12} aria-hidden="true" />}
                          <span className="text-xs text-muted-foreground">
                            {new Date(sub.created_at).toLocaleString()}
                          </span>
                        </div>
                        <span className="text-[10px] text-muted-foreground font-mono">{sub.id.slice(0, 8)}</span>
                      </button>
                      {expandedSubmission === sub.id && (
                        <div className="px-4 pb-4 border-t border-border bg-muted/30">
                          <div className="pt-3 space-y-2">
                            {Object.entries(sub.data || {}).map(([key, value]) => (
                              <div key={key} className="flex items-start gap-2">
                                <span className="text-[10px] font-medium text-muted-foreground uppercase tracking-wider min-w-[80px] pt-0.5">{key}</span>
                                <span className="text-xs text-foreground">{String(value)}</span>
                              </div>
                            ))}
                          </div>
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              ) : (
                <div className="flex flex-col items-center justify-center py-10 text-muted-foreground">
                  <div className="w-12 h-12 rounded-xl bg-muted/50 flex items-center justify-center mb-3">
                    <FileText size={22} className="opacity-40" aria-hidden="true" />
                  </div>
                  <p className="text-sm font-medium">No submissions yet</p>
                  <p className="text-xs mt-1 max-w-xs text-center">Share this form&apos;s public link to start collecting responses. Submissions will appear here in real time.</p>
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
