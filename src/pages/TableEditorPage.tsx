import { useEffect, useState, useCallback, useRef } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { guardDemo } from '../lib/demoGuard';
import { auth } from '../lib/firebase';
import {
  ArrowLeft, Plus, Loader2, Table2, Trash2, Check, X,
  ChevronDown, ChevronUp, GripVertical, AlertCircle, Download, Search, ArrowUpDown,
} from 'lucide-react';
import { Button } from '../components/ui/button';

const BASE_URL = import.meta.env.VITE_BACKEND_URL || 'https://stryda.ai';

// ── Types ──

interface Field {
  id: string;
  name: string;
  type: 'text' | 'number' | 'email' | 'url' | 'date' | 'boolean' | 'select';
  options?: string[]; // for select type
}

interface TableRecord {
  id: string;
  table_id: string;
  data: Record<string, unknown>;
  created_at: string;
  updated_at: string;
}

interface TableData {
  id: string;
  name: string;
  description: string;
  fields: Field[];
  views: unknown[];
  record_count: number;
  created_at: string;
  updated_at: string;
}

// ── API helper ──

async function apiFetch<T>(path: string, options: RequestInit = {}): Promise<T> {
  const user = auth.currentUser;
  const token = user ? await user.getIdToken() : null;
  const res = await fetch(`${BASE_URL}${path}`, {
    ...options,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(options.headers ?? {}),
    },
  });
  if (!res.ok) {
    const text = await res.text().catch(() => res.statusText);
    throw new Error(`Backend error ${res.status}: ${text}`);
  }
  return res.json() as Promise<T>;
}

const FIELD_TYPES: { value: Field['type']; label: string }[] = [
  { value: 'text', label: 'Text' },
  { value: 'number', label: 'Number' },
  { value: 'email', label: 'Email' },
  { value: 'url', label: 'URL' },
  { value: 'date', label: 'Date' },
  { value: 'boolean', label: 'Checkbox' },
  { value: 'select', label: 'Select' },
];

function fieldTypeLabel(type: string) {
  return FIELD_TYPES.find(ft => ft.value === type)?.label || type;
}

// ── Cell component ──

function EditableCell({
  value,
  field,
  onSave,
}: {
  value: unknown;
  field: Field;
  onSave: (val: unknown) => void;
}) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);

  const startEdit = () => {
    if (field.type === 'boolean') {
      onSave(!(value as boolean));
      return;
    }
    setDraft(value != null ? String(value) : '');
    setEditing(true);
    setTimeout(() => inputRef.current?.focus(), 0);
  };

  const commitEdit = () => {
    setEditing(false);
    let parsed: unknown = draft;
    if (field.type === 'number') parsed = draft === '' ? null : Number(draft);
    if (field.type === 'boolean') parsed = draft === 'true';
    onSave(parsed);
  };

  if (field.type === 'boolean') {
    return (
      <div className="flex items-center justify-center h-full">
        <input
          type="checkbox"
          checked={!!value}
          onChange={() => onSave(!value)}
          className="w-4 h-4 rounded border-border accent-primary cursor-pointer"
        />
      </div>
    );
  }

  if (editing) {
    if (field.type === 'select' && field.options) {
      return (
        <select
          ref={inputRef as unknown as React.Ref<HTMLSelectElement>}
          value={draft}
          onChange={e => { setDraft(e.target.value); }}
          onBlur={() => { setEditing(false); onSave(draft); }}
          className="w-full h-full bg-transparent outline-none text-sm px-2 text-foreground"
          autoFocus
        >
          <option value="">--</option>
          {field.options.map(opt => (
            <option key={opt} value={opt}>{opt}</option>
          ))}
        </select>
      );
    }

    return (
      <input
        ref={inputRef}
        type={field.type === 'number' ? 'number' : field.type === 'date' ? 'date' : 'text'}
        value={draft}
        onChange={e => setDraft(e.target.value)}
        onBlur={commitEdit}
        onKeyDown={e => { if (e.key === 'Enter') commitEdit(); if (e.key === 'Escape') setEditing(false); }}
        className="w-full h-full bg-transparent outline-none text-sm px-2 text-foreground"
      />
    );
  }

  // Display mode
  const display = (() => {
    if (value == null || value === '') return <span className="text-muted-foreground/40">--</span>;
    if (field.type === 'url') {
      return (
        <a
          href={String(value)}
          target="_blank"
          rel="noopener noreferrer"
          className="text-primary hover:underline truncate"
          onClick={e => e.stopPropagation()}
        >
          {String(value)}
        </a>
      );
    }
    if (field.type === 'email') {
      return (
        <a
          href={`mailto:${value}`}
          className="text-primary hover:underline truncate"
          onClick={e => e.stopPropagation()}
        >
          {String(value)}
        </a>
      );
    }
    if (field.type === 'date' && value) {
      try {
        return <span>{new Date(String(value)).toLocaleDateString()}</span>;
      } catch {
        return <span>{String(value)}</span>;
      }
    }
    return <span className="truncate">{String(value)}</span>;
  })();

  return (
    <div
      className="w-full h-full flex items-center px-2 cursor-text text-sm min-h-[36px]"
      onClick={startEdit}
    >
      {display}
    </div>
  );
}

// ── Main component ──

export default function TableEditorPage() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();

  const [table, setTable] = useState<TableData | null>(null);
  const [records, setRecords] = useState<TableRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  // Field editing
  const [editingFieldId, setEditingFieldId] = useState<string | null>(null);
  const [editFieldName, setEditFieldName] = useState('');
  const [editFieldType, setEditFieldType] = useState<Field['type']>('text');

  // Add field dialog
  const [showAddField, setShowAddField] = useState(false);
  const [newFieldName, setNewFieldName] = useState('');
  const [newFieldType, setNewFieldType] = useState<Field['type']>('text');
  const [newFieldOptions, setNewFieldOptions] = useState('');

  // Table name editing
  const [editingName, setEditingName] = useState(false);
  const [draftName, setDraftName] = useState('');

  // Search + sort + export
  const [searchQuery, setSearchQuery] = useState('');
  const [sortFieldId, setSortFieldId] = useState<string | null>(null);
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('asc');

  // Error + delete confirmation
  const [actionError, setActionError] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  const fetchTable = useCallback(async () => {
    if (!id) return;
    setLoadError(null);
    try {
      const t = await apiFetch<TableData>(`/api/tables/${id}`);
      setTable(t);
      setDraftName(t.name);
    } catch (e) {
      if (import.meta.env.DEV) console.error('Failed to load table:', e);
      setLoadError((e as Error).message || 'Failed to load table');
    }
  }, [id]);

  const fetchRecords = useCallback(async () => {
    if (!id) return;
    try {
      const res = await apiFetch<{ records: TableRecord[] }>(`/api/tables/${id}/records?limit=500`);
      setRecords(res.records);
    } catch (e) {
      if (import.meta.env.DEV) console.error('Failed to load records:', e);
      setActionError('Failed to load records. Please try refreshing.');
    }
  }, [id]);

  useEffect(() => {
    setLoading(true);
    Promise.all([fetchTable(), fetchRecords()]).finally(() => setLoading(false));
  }, [fetchTable, fetchRecords]);

  // ── Save helpers ──

  const saveTable = async (updates: Partial<TableData>) => {
    if (!id || !table) return;
    setSaving(true);
    setActionError(null);
    try {
      const updated = await apiFetch<TableData>(`/api/tables/${id}`, {
        method: 'PUT',
        body: JSON.stringify(updates),
      });
      setTable(updated);
    } catch (e) {
      const msg = e instanceof Error ? e.message : 'Failed to save table';
      setActionError(msg);
      if (import.meta.env.DEV) console.error('[TableEditor] saveTable error:', e);
    } finally {
      setSaving(false);
    }
  };

  const saveRecord = async (recordId: string, data: Record<string, unknown>) => {
    if (!id) return;
    setActionError(null);
    try {
      await apiFetch(`/api/tables/${id}/records/${recordId}`, {
        method: 'PUT',
        body: JSON.stringify({ data }),
      });
    } catch (e) {
      const msg = e instanceof Error ? e.message : 'Failed to save record';
      setActionError(msg);
      if (import.meta.env.DEV) console.error('[TableEditor] saveRecord error:', e);
    }
  };

  // ── Handlers ──

  const handleAddField = async () => {
    if (!guardDemo('add fields')) return;
    if (!newFieldName.trim() || !table) return;
    const newField: Field = {
      id: `fld_${Date.now()}`,
      name: newFieldName.trim(),
      type: newFieldType,
      ...(newFieldType === 'select' && newFieldOptions.trim()
        ? { options: newFieldOptions.split(',').map(o => o.trim()).filter(Boolean) }
        : {}),
    };
    await saveTable({ fields: [...(table.fields || []), newField] });
    setShowAddField(false);
    setNewFieldName('');
    setNewFieldType('text');
    setNewFieldOptions('');
  };

  const handleUpdateField = async (fieldId: string) => {
    if (!guardDemo('edit fields')) return;
    if (!table) return;
    const updated = (table.fields || []).map(f =>
      f.id === fieldId ? { ...f, name: editFieldName, type: editFieldType } : f
    );
    await saveTable({ fields: updated });
    setEditingFieldId(null);
  };

  const handleDeleteField = async (fieldId: string) => {
    if (!guardDemo('delete fields')) return;
    if (!table) return;
    const updated = (table.fields || []).filter(f => f.id !== fieldId);
    await saveTable({ fields: updated });
  };

  const handleAddRecord = async () => {
    if (!guardDemo('add records')) return;
    if (!id) return;
    setActionError(null);
    try {
      const record = await apiFetch<TableRecord>(`/api/tables/${id}/records`, {
        method: 'POST',
        body: JSON.stringify({ data: {} }),
      });
      setRecords(prev => [record, ...prev]);
    } catch (e) {
      const msg = e instanceof Error ? e.message : 'Failed to add record';
      setActionError(msg);
      if (import.meta.env.DEV) console.error('[TableEditor] addRecord error:', e);
    }
  };

  const handleDeleteRecord = async (recordId: string) => {
    if (!guardDemo('delete records')) return;
    if (!id) return;
    setDeletingId(recordId);
    setActionError(null);
    try {
      await apiFetch(`/api/tables/${id}/records/${recordId}`, { method: 'DELETE' });
      setRecords(prev => prev.filter(r => r.id !== recordId));
    } catch (e) {
      const msg = e instanceof Error ? e.message : 'Failed to delete record';
      setActionError(msg);
      if (import.meta.env.DEV) console.error('[TableEditor] deleteRecord error:', e);
    } finally {
      setDeletingId(null);
      setConfirmDeleteId(null);
    }
  };

  const handleCellSave = async (recordId: string, fieldId: string, value: unknown) => {
    if (!guardDemo('edit records')) return;
    await saveRecord(recordId, { [fieldId]: value });
    setRecords(prev =>
      prev.map(r =>
        r.id === recordId ? { ...r, data: { ...r.data, [fieldId]: value } } : r
      )
    );
  };

  const handleSaveName = async () => {
    if (!guardDemo('rename tables')) return;
    if (draftName.trim() && draftName !== table?.name) {
      await saveTable({ name: draftName.trim() });
    }
    setEditingName(false);
  };

  const fields = table?.fields || [];

  // Filter records by search query across all field values
  const filteredRecords = searchQuery.trim()
    ? records.filter(r => {
        const q = searchQuery.toLowerCase();
        return fields.some(f => {
          const val = r.data[f.id];
          return val != null && String(val).toLowerCase().includes(q);
        });
      })
    : records;

  const sortedRecords = sortFieldId
    ? [...filteredRecords].sort((a, b) => {
        const valA = a.data[sortFieldId] ?? '';
        const valB = b.data[sortFieldId] ?? '';
        const strA = String(valA).toLowerCase();
        const strB = String(valB).toLowerCase();
        const numA = Number(valA);
        const numB = Number(valB);
        let cmp: number;
        if (!isNaN(numA) && !isNaN(numB) && String(valA) !== '' && String(valB) !== '') {
          cmp = numA - numB;
        } else {
          cmp = strA.localeCompare(strB);
        }
        return sortDir === 'asc' ? cmp : -cmp;
      })
    : filteredRecords;

  const handleColumnSort = (fieldId: string) => {
    if (sortFieldId === fieldId) {
      setSortDir(prev => prev === 'asc' ? 'desc' : 'asc');
    } else {
      setSortFieldId(fieldId);
      setSortDir('asc');
    }
  };

  const handleExportCSV = () => {
    if (sortedRecords.length === 0 || fields.length === 0) return;
    const esc = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const headers = fields.map(f => esc(f.name)).join(',');
    const rows = sortedRecords.map(r =>
      fields.map(f => esc(r.data[f.id] ?? '')).join(',')
    );
    const csv = [headers, ...rows].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${table?.name || 'table'}-records-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  if (loadError) {
    return (
      <div className="min-h-screen bg-background flex items-center justify-center">
        <div className="text-center max-w-sm mx-4">
          <AlertCircle size={32} className="text-destructive mx-auto mb-4" aria-hidden="true" />
          <h2 className="text-lg font-semibold mb-2">Failed to load table</h2>
          <p className="text-sm text-muted-foreground mb-6">{loadError}</p>
          <div className="flex justify-center gap-3">
            <Button onClick={fetchTable}>Try again</Button>
            <Button variant="outline" onClick={() => navigate('/tables')}>
              <ArrowLeft size={14} className="mr-1.5" aria-hidden="true" /> Back to Tables
            </Button>
          </div>
        </div>
      </div>
    );
  }

  if (loading || !table) {
    return (
      <div className="h-screen flex flex-col bg-background">
        {/* Skeleton header */}
        <div className="bg-card border-b border-border px-4 py-3 flex items-center gap-4 shrink-0">
          <div className="w-8 h-8 rounded-lg bg-muted animate-pulse" />
          <div className="w-8 h-8 rounded-lg bg-muted animate-pulse" />
          <div className="flex-1 space-y-1.5">
            <div className="h-4 w-40 bg-muted animate-pulse rounded" />
            <div className="h-3 w-24 bg-muted animate-pulse rounded" />
          </div>
          <div className="flex items-center gap-2">
            <div className="h-8 w-24 bg-muted animate-pulse rounded-lg" />
            <div className="h-8 w-24 bg-muted animate-pulse rounded-lg" />
          </div>
        </div>
        {/* Skeleton spreadsheet */}
        <div className="flex-1 overflow-hidden p-0">
          {/* Column headers */}
          <div className="flex border-b border-border bg-muted/30 px-2">
            <div className="w-10 h-9 shrink-0" />
            {Array.from({ length: 5 }).map((_, i) => (
              <div key={i} className="flex-1 min-w-[140px] h-9 flex items-center px-3">
                <div className="h-3 w-20 bg-muted animate-pulse rounded" />
              </div>
            ))}
          </div>
          {/* Rows */}
          {Array.from({ length: 10 }).map((_, r) => (
            <div key={r} className="flex border-b border-border/50 px-2">
              <div className="w-10 h-10 flex items-center justify-center shrink-0">
                <div className="h-3 w-4 bg-muted animate-pulse rounded" />
              </div>
              {Array.from({ length: 5 }).map((_, c) => (
                <div key={c} className="flex-1 min-w-[140px] h-10 flex items-center px-3">
                  <div className={`h-3 bg-muted animate-pulse rounded`} style={{ width: `${50 + ((r + c) % 4) * 15}%` }} />
                </div>
              ))}
            </div>
          ))}
        </div>
      </div>
    );
  }

  return (
    <div className="h-screen flex flex-col bg-background">
      {/* Header */}
      <div className="bg-card border-b border-border px-4 py-3 flex items-center gap-4 shrink-0">
        <button
          onClick={() => navigate('/tables')}
          className="p-1.5 hover:bg-accent rounded-lg text-muted-foreground hover:text-foreground transition-colors"
          aria-label="Back to tables"
        >
          <ArrowLeft size={18} aria-hidden="true" />
        </button>

        <div className="w-8 h-8 rounded-lg bg-primary/10 flex items-center justify-center">
          <Table2 size={16} className="text-primary" aria-hidden="true" />
        </div>

        <div className="flex-1 min-w-0">
          {editingName ? (
            <div className="flex items-center gap-2">
              <input
                value={draftName}
                onChange={e => setDraftName(e.target.value)}
                onBlur={handleSaveName}
                onKeyDown={e => { if (e.key === 'Enter') handleSaveName(); if (e.key === 'Escape') setEditingName(false); }}
                className="text-base font-semibold text-foreground bg-transparent border-b border-primary outline-none w-64"
                autoFocus
                aria-label="Table name"
              />
            </div>
          ) : (
            <div onClick={() => { setDraftName(table.name); setEditingName(true); }} className="cursor-text">
              <h1 className="text-base font-semibold text-foreground truncate">{table.name}</h1>
              <p className="text-[11px] text-muted-foreground truncate">{table.description || 'No description'}</p>
            </div>
          )}
        </div>

        <div className="flex items-center gap-3 text-xs text-muted-foreground shrink-0">
          <span>{fields.length} fields</span>
          <span className="text-border">|</span>
          <span>{records.length} records</span>
          {saving && <Loader2 size={12} className="animate-spin text-primary" aria-hidden="true" />}
        </div>

        {/* Toolbar */}
        <div className="flex items-center gap-2 shrink-0" role="toolbar" aria-label="Table actions">
          <div className="relative">
            <Search size={12} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-muted-foreground pointer-events-none" aria-hidden="true" />
            <input
              value={searchQuery}
              onChange={e => setSearchQuery(e.target.value)}
              placeholder="Search records..."
              aria-label="Search records"
              className="h-8 w-44 pl-7 pr-2 rounded-lg border bg-background text-xs text-foreground placeholder:text-muted-foreground outline-none focus:ring-2 focus:ring-ring transition-all"
            />
          </div>
          {sortedRecords.length > 0 && fields.length > 0 && (
            <Button variant="outline" size="sm" onClick={handleExportCSV} className="text-xs gap-1" aria-label="Export records as CSV">
              <Download size={12} aria-hidden="true" /> CSV
            </Button>
          )}
          <Button
            variant="outline"
            size="sm"
            onClick={() => setShowAddField(true)}
            className="text-xs gap-1"
            aria-label="Add field"
          >
            <Plus size={12} aria-hidden="true" /> Field
          </Button>
          <Button
            size="sm"
            onClick={handleAddRecord}
            className="text-xs gap-1 bg-primary hover:bg-primary/90"
            aria-label="Add record"
          >
            <Plus size={12} aria-hidden="true" /> Record
          </Button>
        </div>
      </div>

      {/* Error banner */}
      {actionError && (
        <div role="alert" className="px-4 py-2 bg-destructive/10 border-b border-destructive/20 flex items-center gap-2 text-sm text-destructive shrink-0">
          <AlertCircle size={14} aria-hidden="true" />
          <span className="flex-1">{actionError}</span>
          <button onClick={() => setActionError(null)} className="p-0.5 hover:bg-destructive/20 rounded" aria-label="Dismiss error"><X size={14} aria-hidden="true" /></button>
        </div>
      )}

      {/* Delete confirmation dialog */}
      {confirmDeleteId && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50">
          <div className="bg-card border border-border rounded-xl w-full max-w-sm p-5 shadow-xl" role="alertdialog" aria-modal="true" aria-label="Confirm delete record">
            <h3 className="text-sm font-semibold mb-2">Delete Record</h3>
            <p className="text-xs text-muted-foreground mb-4">Are you sure you want to delete this record? This action cannot be undone.</p>
            <div className="flex gap-2">
              <Button
                variant="destructive"
                size="sm"
                className="flex-1"
                onClick={() => handleDeleteRecord(confirmDeleteId)}
                disabled={deletingId === confirmDeleteId}
              >
                {deletingId === confirmDeleteId ? <><Loader2 size={12} className="animate-spin" aria-hidden="true" /> Deleting...</> : <><Trash2 size={12} aria-hidden="true" /> Delete</>}
              </Button>
              <Button variant="outline" size="sm" className="flex-1" onClick={() => setConfirmDeleteId(null)}>Cancel</Button>
            </div>
          </div>
        </div>
      )}

      {/* Add field dialog */}
      {showAddField && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50">
          <div className="bg-card border border-border rounded-xl w-full max-w-sm p-5 shadow-xl">
            <h3 className="text-sm font-semibold mb-4">Add Field</h3>
            <div className="space-y-3">
              <div>
                <label className="block text-xs text-muted-foreground mb-1">Name</label>
                <input
                  value={newFieldName}
                  onChange={e => setNewFieldName(e.target.value)}
                  placeholder="Field name"
                  className="w-full px-3 py-2 bg-muted border border-border rounded-lg text-sm text-foreground outline-none focus:ring-2 focus:ring-ring"
                  autoFocus
                  onKeyDown={e => e.key === 'Enter' && handleAddField()}
                />
              </div>
              <div>
                <label className="block text-xs text-muted-foreground mb-1">Type</label>
                <select
                  value={newFieldType}
                  onChange={e => setNewFieldType(e.target.value as Field['type'])}
                  className="w-full px-3 py-2 bg-muted border border-border rounded-lg text-sm text-foreground outline-none focus:ring-2 focus:ring-ring"
                >
                  {FIELD_TYPES.map(ft => (
                    <option key={ft.value} value={ft.value}>{ft.label}</option>
                  ))}
                </select>
              </div>
              {newFieldType === 'select' && (
                <div>
                  <label className="block text-xs text-muted-foreground mb-1">Options (comma-separated)</label>
                  <input
                    value={newFieldOptions}
                    onChange={e => setNewFieldOptions(e.target.value)}
                    placeholder="Option 1, Option 2, Option 3"
                    className="w-full px-3 py-2 bg-muted border border-border rounded-lg text-sm text-foreground outline-none focus:ring-2 focus:ring-ring"
                  />
                </div>
              )}
            </div>
            <div className="flex gap-2 mt-5">
              <Button onClick={handleAddField} disabled={!newFieldName.trim()} className="flex-1 bg-primary hover:bg-primary/90">
                Add
              </Button>
              <Button variant="outline" onClick={() => { setShowAddField(false); setNewFieldName(''); setNewFieldType('text'); setNewFieldOptions(''); }} className="flex-1">
                Cancel
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* Spreadsheet grid */}
      <div className="flex-1 overflow-auto">
        <table className="w-full border-collapse min-w-[800px]">
          {/* Column headers */}
          <thead className="sticky top-0 z-10">
            <tr className="bg-card border-b border-border">
              {/* Row number column */}
              <th className="w-12 px-2 py-2 text-[10px] text-muted-foreground font-medium text-center border-r border-border bg-card">
                #
              </th>
              {fields.map(field => (
                <th
                  key={field.id}
                  className="px-0 py-0 text-left border-r border-border bg-card min-w-[160px] max-w-[300px]"
                >
                  {editingFieldId === field.id ? (
                    <div className="flex items-center gap-1 px-2 py-1.5">
                      <input
                        value={editFieldName}
                        onChange={e => setEditFieldName(e.target.value)}
                        className="flex-1 text-xs font-medium bg-transparent outline-none border-b border-primary text-foreground"
                        autoFocus
                        onKeyDown={e => { if (e.key === 'Enter') handleUpdateField(field.id); if (e.key === 'Escape') setEditingFieldId(null); }}
                      />
                      <select
                        value={editFieldType}
                        onChange={e => setEditFieldType(e.target.value as Field['type'])}
                        className="text-[10px] bg-muted border border-border rounded px-1 py-0.5 text-foreground outline-none"
                      >
                        {FIELD_TYPES.map(ft => (
                          <option key={ft.value} value={ft.value}>{ft.label}</option>
                        ))}
                      </select>
                      <button onClick={() => handleUpdateField(field.id)} className="p-0.5 hover:bg-primary/20 rounded text-primary" aria-label="Save field changes">
                        <Check size={12} aria-hidden="true" />
                      </button>
                      <button onClick={() => handleDeleteField(field.id)} className="p-0.5 hover:bg-destructive/20 rounded text-destructive" aria-label={`Delete field ${field.name}`}>
                        <Trash2 size={10} aria-hidden="true" />
                      </button>
                      <button onClick={() => setEditingFieldId(null)} className="p-0.5 hover:bg-accent rounded text-muted-foreground" aria-label="Cancel editing field">
                        <X size={12} aria-hidden="true" />
                      </button>
                    </div>
                  ) : (
                    <div className="flex items-center gap-0">
                      <div
                        className="flex-1 flex items-center gap-1.5 px-3 py-2 cursor-pointer hover:bg-accent/50 transition-colors group min-w-0"
                        onClick={() => {
                          setEditingFieldId(field.id);
                          setEditFieldName(field.name);
                          setEditFieldType(field.type);
                        }}
                      >
                        <span className="text-xs font-medium text-foreground truncate">{field.name}</span>
                        <span className="text-[10px] text-muted-foreground/60 shrink-0">{fieldTypeLabel(field.type)}</span>
                      </div>
                      <button
                        onClick={(e) => { e.stopPropagation(); handleColumnSort(field.id); }}
                        className="p-1 mr-1 rounded hover:bg-accent/80 text-muted-foreground/40 hover:text-foreground transition-colors shrink-0"
                        aria-label={`Sort by ${field.name}`}
                        title={`Sort by ${field.name}`}
                      >
                        {sortFieldId === field.id ? (
                          sortDir === 'asc' ? <ChevronUp size={12} aria-hidden="true" /> : <ChevronDown size={12} aria-hidden="true" />
                        ) : (
                          <ArrowUpDown size={10} className="opacity-0 group-hover:opacity-100" aria-hidden="true" />
                        )}
                      </button>
                    </div>
                  )}
                </th>
              ))}
              {/* Actions column */}
              <th className="w-10 bg-card border-r border-border" />
            </tr>
          </thead>

          <tbody>
            {sortedRecords.length === 0 ? (
              <tr>
                <td colSpan={fields.length + 2} className="text-center py-16 text-sm text-muted-foreground">
                  <div className="flex flex-col items-center gap-2">
                    <GripVertical size={20} className="text-muted-foreground/30" aria-hidden="true" />
                    <p>{searchQuery ? `No records match "${searchQuery}"` : 'No records yet'}</p>
                    {!searchQuery && (
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={handleAddRecord}
                        className="mt-2 text-xs gap-1"
                      >
                        <Plus size={12} aria-hidden="true" /> Add first record
                      </Button>
                    )}
                  </div>
                </td>
              </tr>
            ) : (
              sortedRecords.map((record, rowIdx) => (
                <tr
                  key={record.id}
                  className={`border-b border-border hover:bg-accent/30 transition-colors ${
                    rowIdx % 2 === 1 ? 'bg-muted/30' : 'bg-background'
                  }`}
                >
                  {/* Row number */}
                  <td className="px-2 py-0 text-[10px] text-muted-foreground text-center border-r border-border font-mono">
                    {rowIdx + 1}
                  </td>
                  {/* Data cells */}
                  {fields.map(field => (
                    <td
                      key={field.id}
                      className="px-0 py-0 border-r border-border"
                    >
                      <EditableCell
                        value={record.data[field.id]}
                        field={field}
                        onSave={(val) => handleCellSave(record.id, field.id, val)}
                      />
                    </td>
                  ))}
                  {/* Delete row button */}
                  <td className="px-1 py-0 text-center">
                    <button
                      onClick={() => setConfirmDeleteId(record.id)}
                      className="p-1 rounded hover:bg-destructive/10 text-muted-foreground/40 hover:text-destructive transition-colors"
                      style={{ opacity: undefined }}
                      onMouseEnter={e => (e.currentTarget.style.opacity = '1')}
                      onMouseLeave={e => (e.currentTarget.style.opacity = '0.3')}
                      title="Delete record"
                      aria-label={`Delete record ${rowIdx + 1}`}
                    >
                      <Trash2 size={12} aria-hidden="true" />
                    </button>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
