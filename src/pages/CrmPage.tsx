import { useEffect, useState, useMemo } from 'react';
import { Users, Plus, Search, Building2, DollarSign, Activity, TrendingUp, ChevronDown, ChevronRight, ChevronLeft, ChevronsLeft, ChevronsRight, Phone, Mail, MoreHorizontal, Trash2, UserCircle, Briefcase, Download, AlertTriangle, ArrowUpDown, Loader2, X } from 'lucide-react';
import { guardDemo } from '../lib/demoGuard';
import { authedFetch as apiFetch } from '../lib/authedFetch';
import { Button } from '../components/ui/button';
import { Card } from '../components/ui/card';
import { Badge } from '../components/ui/badge';
import { Input } from '../components/ui/input';
import { Tabs, TabsList, TabsTrigger, TabsContent } from '../components/ui/tabs';

interface Contact {
  id: string; name: string; email: string; phone: string; company_name: string;
  title: string; status: string; tags: string[]; created_at: string;
}
interface Company {
  id: string; name: string; domain: string; industry: string;
  contact_count: number; total_deal_value: number; created_at: string;
}
interface Deal {
  id: string; name: string; value: number; stage: string; probability: number;
  contact_name?: string; company_name?: string; expected_close_date: string | null;
}

const STAGES = ['lead', 'qualified', 'proposal', 'negotiation', 'won', 'lost'];

const STAGE_COLORS: Record<string, string> = {
  lead: 'bg-zinc-500',
  qualified: 'bg-blue-500',
  proposal: 'bg-indigo-500',
  negotiation: 'bg-amber-500',
  won: 'bg-emerald-500',
  lost: 'bg-red-500',
};

const STAGE_HEADER_BG: Record<string, string> = {
  lead: 'bg-zinc-500/5 border-zinc-500/20',
  qualified: 'bg-blue-500/5 border-blue-500/20',
  proposal: 'bg-indigo-500/5 border-indigo-500/20',
  negotiation: 'bg-amber-500/5 border-amber-500/20',
  won: 'bg-emerald-500/5 border-emerald-500/20',
  lost: 'bg-red-500/5 border-red-500/20',
};

const STAGE_BADGE_STYLE: Record<string, string> = {
  lead: 'bg-zinc-500/10 text-zinc-600 dark:text-zinc-400 border-zinc-500/20',
  qualified: 'bg-blue-500/10 text-blue-600 dark:text-blue-400 border-blue-500/20',
  proposal: 'bg-indigo-500/10 text-indigo-600 dark:text-indigo-400 border-indigo-500/20',
  negotiation: 'bg-amber-500/10 text-amber-600 dark:text-amber-400 border-amber-500/20',
  won: 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/20',
  lost: 'bg-red-500/10 text-red-600 dark:text-red-400 border-red-500/20',
};

function getInitials(name: string) {
  if (!name) return '??';
  return name.split(' ').filter(Boolean).map(n => n[0]).join('').toUpperCase().slice(0, 2) || '??';
}

function getAvatarColor(name: string) {
  const colors = [
    'bg-blue-500/15 text-blue-600 dark:text-blue-400',
    'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400',
    'bg-violet-500/15 text-violet-600 dark:text-violet-400',
    'bg-amber-500/15 text-amber-600 dark:text-amber-400',
    'bg-rose-500/15 text-rose-600 dark:text-rose-400',
    'bg-cyan-500/15 text-cyan-600 dark:text-cyan-400',
  ];
  if (!name) return colors[0];
  const idx = name.split('').reduce((acc, c) => acc + c.charCodeAt(0), 0) % colors.length;
  return colors[idx];
}

function SkeletonLoader() {
  return (
    <div className="p-4 sm:p-6 max-w-[1400px] mx-auto space-y-6">
      <div className="flex items-center justify-between">
        <div className="space-y-2">
          <div className="h-7 w-32 bg-muted rounded-lg animate-pulse" />
          <div className="h-4 w-64 bg-muted rounded animate-pulse" />
        </div>
        <div className="h-9 w-32 bg-muted rounded-lg animate-pulse" />
      </div>
      <div className="h-10 w-80 bg-muted rounded-lg animate-pulse" />
      <div className="grid grid-cols-3 gap-4">
        {[1, 2, 3].map(i => (
          <div key={i} className="h-32 bg-muted rounded-xl animate-pulse" />
        ))}
      </div>
      <div className="space-y-3">
        {[1, 2, 3, 4].map(i => (
          <div key={i} className="h-16 bg-muted rounded-xl animate-pulse" />
        ))}
      </div>
    </div>
  );
}

export default function CrmPage() {
  const [contacts, setContacts] = useState<Contact[]>([]);
  const [companies, setCompanies] = useState<Company[]>([]);
  const [deals, setDeals] = useState<Deal[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [search, setSearch] = useState('');
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [showAddContact, setShowAddContact] = useState(false);
  const [addError, setAddError] = useState<string | null>(null);
  const [newContact, setNewContact] = useState({ name: '', email: '', phone: '', company_name: '', title: '' });
  const [contactsPage, setContactsPage] = useState(1);
  const [contactSortBy, setContactSortBy] = useState<'newest' | 'name' | 'company' | 'status'>('newest');
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [bulkDeleting, setBulkDeleting] = useState(false);
  const [confirmBulkDelete, setConfirmBulkDelete] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const CONTACTS_PAGE_SIZE = 25;

  // Escape key to dismiss confirmation dialog
  useEffect(() => {
    if (!confirmBulkDelete) return;
    const handler = (e: KeyboardEvent) => { if (e.key === 'Escape') setConfirmBulkDelete(false); };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [confirmBulkDelete]);

  const toggleSelect = (id: string, e: React.MouseEvent) => {
    e.stopPropagation();
    setSelectedIds(prev => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id); else next.add(id);
      return next;
    });
  };

  const handleBulkDelete = async () => {
    if (!guardDemo('delete contacts')) return;
    if (selectedIds.size === 0) return;
    setConfirmBulkDelete(false);
    setBulkDeleting(true);
    try {
      await apiFetch('/api/crm/contacts/bulk-delete', {
        method: 'POST',
        body: JSON.stringify({ contact_ids: [...selectedIds] }),
      });
      setSelectedIds(new Set());
      loadData();
    } catch (e) {
      setActionError(`Bulk delete failed: ${(e as Error).message || 'Unknown error'}`);
    } finally {
      setBulkDeleting(false);
    }
  };

  const loadData = () => {
    setLoading(true);
    setLoadError('');
    Promise.all([
      apiFetch<Contact[] | { items: Contact[]; total: number }>('/api/crm/contacts').then(r => Array.isArray(r) ? r : r.items ?? []).catch((e) => {
        if (import.meta.env.DEV) console.error('[CRM] contacts:', e);
        setLoadError('Failed to load contacts');
        return [] as Contact[];
      }),
      apiFetch<Company[] | { items: Company[]; total: number }>('/api/crm/companies').then(r => Array.isArray(r) ? r : r.items ?? []).catch((e) => {
        if (import.meta.env.DEV) console.error('[CRM] companies:', e);
        setLoadError(prev => prev || 'Failed to load companies');
        return [] as Company[];
      }),
      apiFetch<Deal[] | { items: Deal[]; total: number }>('/api/crm/deals').then(r => Array.isArray(r) ? r : r.items ?? []).catch((e) => {
        if (import.meta.env.DEV) console.error('[CRM] deals:', e);
        setLoadError(prev => prev || 'Failed to load deals');
        return [] as Deal[];
      }),
    ]).then(async ([c, co, d]) => {
      // Fall back to Firestore demo data for guest/new users
      if (c.length === 0 || co.length === 0) {
        try {
          const { getAllDocs } = await import('../api/firestoreApi');
          if (c.length === 0) { const firestoreContacts = await getAllDocs<Contact>('contacts'); if (firestoreContacts.length > 0) c = firestoreContacts; }
          if (co.length === 0) { const firestoreCompanies = await getAllDocs<Company>('companies'); if (firestoreCompanies.length > 0) co = firestoreCompanies; }
        } catch { /* ignore */ }
      }
      setContacts(c); setCompanies(co); setDeals(d);
    })
      .catch((e) => { setLoadError((e as Error).message || 'Failed to load CRM data'); })
      .finally(() => setLoading(false));
  };

  useEffect(() => { loadData(); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const filteredContacts = useMemo(() =>
    contacts
      .filter(c => (c.name || '').toLowerCase().includes(search.toLowerCase()) || (c.email || '').toLowerCase().includes(search.toLowerCase()) || (c.company_name || '').toLowerCase().includes(search.toLowerCase()))
      .sort((a, b) => {
        switch (contactSortBy) {
          case 'name': return a.name.localeCompare(b.name);
          case 'company': return (a.company_name || '').localeCompare(b.company_name || '');
          case 'status': return (a.status || '').localeCompare(b.status || '');
          default: return (b.created_at || '').localeCompare(a.created_at || '');
        }
      }),
    [contacts, search, contactSortBy]
  );

  // Reset to page 1 when search/sort changes
  useEffect(() => { setContactsPage(1); }, [search, contactSortBy]);

  const totalContactPages = Math.max(1, Math.ceil(filteredContacts.length / CONTACTS_PAGE_SIZE));
  const safeContactsPage = Math.min(contactsPage, totalContactPages);
  const paginatedContacts = filteredContacts.slice(
    (safeContactsPage - 1) * CONTACTS_PAGE_SIZE,
    safeContactsPage * CONTACTS_PAGE_SIZE,
  );

  const dealsByStage = useMemo(() => {
    const map: Record<string, Deal[]> = {};
    STAGES.forEach(s => map[s] = []);
    deals.forEach(d => { if (map[d.stage]) map[d.stage].push(d); else map[d.stage] = [d]; });
    return map;
  }, [deals]);

  const totalPipelineValue = deals.filter(d => d.stage !== 'lost').reduce((s, d) => s + d.value, 0);
  const wonValue = deals.filter(d => d.stage === 'won').reduce((s, d) => s + d.value, 0);
  const winRate = deals.length > 0 ? Math.round((deals.filter(d => d.stage === 'won').length / deals.length) * 100) : 0;

  const handleAddContact = async () => {
    if (!newContact.name.trim()) { setAddError('Name is required'); return; }
    setAddError(null);
    try {
      const c = await apiFetch<Contact>('/api/crm/contacts', { method: 'POST', body: JSON.stringify(newContact) });
      setContacts(prev => [c, ...prev]);
      setNewContact({ name: '', email: '', phone: '', company_name: '', title: '' });
      setShowAddContact(false);
    } catch (e) {
      if (import.meta.env.DEV) console.error('[CRM] add contact:', e);
      setAddError((e as Error).message || 'Failed to add contact');
    }
  };

  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState<string | null>(null);

  const handleExportContacts = () => {
    setExporting(true);
    setExportError(null);
    try {
      const headers = ['Name', 'Email', 'Phone', 'Company', 'Title', 'Status', 'Tags', 'Created'];
      const rows = filteredContacts.map(c => [
        c.name,
        c.email,
        c.phone,
        c.company_name,
        c.title,
        c.status,
        (c.tags || []).join('; '),
        c.created_at ? new Date(c.created_at).toLocaleDateString() : '',
      ]);
      const csv = [headers, ...rows].map(r => r.map(v => `"${String(v).replace(/"/g, '""')}"`).join(',')).join('\n');
      const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `crm_contacts_${new Date().toISOString().slice(0, 10)}.csv`;
      a.click();
      URL.revokeObjectURL(url);
    } catch (e) {
      setExportError((e as Error).message || 'Export failed');
      if (import.meta.env.DEV) console.error('CRM export failed:', e);
    } finally {
      setExporting(false);
    }
  };

  if (loading) return <SkeletonLoader />;

  if (loadError) {
    return (
      <div className="p-4 sm:p-6 max-w-[1400px] mx-auto">
        <div className="flex flex-col items-center justify-center gap-4 py-20 text-center">
          <p role="alert" className="text-sm text-destructive">{loadError}</p>
          <Button size="sm" onClick={loadData}>Retry</Button>
        </div>
      </div>
    );
  }

  return (
    <div className="p-4 sm:p-6 max-w-[1400px] mx-auto space-y-6">
      {/* Page Header */}
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-primary/10 flex items-center justify-center">
            <Users size={20} className="text-primary" aria-hidden="true" />
          </div>
          <div>
            <h1 className="text-2xl font-bold tracking-tight text-foreground">CRM</h1>
            <p className="text-sm text-muted-foreground">Manage contacts, companies, deals, and pipeline</p>
          </div>
        </div>
        <Button size="sm" onClick={() => setShowAddContact(!showAddContact)} className="rounded-lg" aria-expanded={showAddContact} aria-label="Add contact">
          <Plus size={14} className="mr-1.5" aria-hidden="true" /> Add Contact
        </Button>
      </div>

      <Tabs defaultValue="contacts" className="space-y-6">
        <TabsList className="bg-muted/50 p-1 rounded-lg">
          <TabsTrigger value="contacts" className="rounded-md text-sm data-[state=active]:shadow-sm">Contacts</TabsTrigger>
          <TabsTrigger value="companies" className="rounded-md text-sm data-[state=active]:shadow-sm">Companies</TabsTrigger>
          <TabsTrigger value="deals" className="rounded-md text-sm data-[state=active]:shadow-sm">Deals</TabsTrigger>
          <TabsTrigger value="pipeline" className="rounded-md text-sm data-[state=active]:shadow-sm">Pipeline</TabsTrigger>
        </TabsList>

        {/* Contacts Tab */}
        <TabsContent value="contacts" className="space-y-4">
          {exportError && (
            <div role="alert" className="flex items-center gap-2 px-4 py-2.5 rounded-lg border border-destructive/30 bg-destructive/5 text-sm text-destructive">
              <AlertTriangle size={14} className="shrink-0" aria-hidden="true" />
              <span className="flex-1">{exportError}</span>
              <button onClick={() => setExportError(null)} className="text-xs underline underline-offset-2" aria-label="Dismiss export error">Dismiss</button>
            </div>
          )}
          <div className="flex items-center gap-3">
            <div className="relative flex-1 max-w-sm">
              <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
              <Input placeholder="Search contacts..." value={search} onChange={e => setSearch(e.target.value)} className="pl-9 h-9 rounded-lg" aria-label="Search contacts" />
            </div>
            <div className="relative">
              <select
                value={contactSortBy}
                onChange={e => setContactSortBy(e.target.value as typeof contactSortBy)}
                aria-label="Sort contacts"
                className="h-9 pl-8 pr-3 rounded-lg border bg-background text-sm text-foreground appearance-none cursor-pointer hover:border-muted-foreground/50 transition-colors"
              >
                <option value="newest">Newest</option>
                <option value="name">Name A–Z</option>
                <option value="company">Company</option>
                <option value="status">Status</option>
              </select>
              <ArrowUpDown size={13} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-muted-foreground pointer-events-none" aria-hidden="true" />
            </div>
            {filteredContacts.length > 0 && (
              <Button size="sm" variant="outline" onClick={handleExportContacts} disabled={exporting} className="rounded-lg h-9" aria-label="Export contacts as CSV">
                <Download size={14} className="mr-1.5" aria-hidden="true" /> {exporting ? 'Exporting...' : `Export CSV (${filteredContacts.length})`}
              </Button>
            )}
          </div>

          {showAddContact && (
            <Card className="p-5 space-y-4 border-dashed border-2 rounded-xl">
              <h3 className="text-sm font-semibold text-foreground">New Contact</h3>
              <div className="grid grid-cols-2 gap-3">
                <Input placeholder="Name *" value={newContact.name} onChange={e => setNewContact(p => ({ ...p, name: e.target.value }))} className="h-9 rounded-lg" aria-label="Contact name (required)" />
                <Input placeholder="Email" value={newContact.email} onChange={e => setNewContact(p => ({ ...p, email: e.target.value }))} className="h-9 rounded-lg" aria-label="Contact email" />
                <Input placeholder="Phone" value={newContact.phone} onChange={e => setNewContact(p => ({ ...p, phone: e.target.value }))} className="h-9 rounded-lg" aria-label="Contact phone" />
                <Input placeholder="Company" value={newContact.company_name} onChange={e => setNewContact(p => ({ ...p, company_name: e.target.value }))} className="h-9 rounded-lg" aria-label="Company name" />
                <Input placeholder="Title" value={newContact.title} onChange={e => setNewContact(p => ({ ...p, title: e.target.value }))} className="h-9 rounded-lg" aria-label="Contact title" />
              </div>
              {addError && <p role="alert" className="text-xs text-destructive">{addError}</p>}
              <div className="flex gap-2">
                <Button size="sm" onClick={handleAddContact} className="rounded-lg">Save Contact</Button>
                <Button size="sm" variant="ghost" onClick={() => { setShowAddContact(false); setAddError(null); }} className="rounded-lg">Cancel</Button>
              </div>
            </Card>
          )}

          {/* Action error banner */}
          {actionError && (
            <div role="alert" className="flex items-center justify-between px-4 py-3 rounded-lg bg-destructive/10 border border-destructive/20 text-sm text-destructive mb-4">
              <span>{actionError}</span>
              <button onClick={() => setActionError(null)} aria-label="Dismiss error" className="p-1 hover:bg-destructive/10 rounded transition-colors"><X size={14} aria-hidden="true" /></button>
            </div>
          )}

          {/* Bulk action bar */}
          {selectedIds.size > 0 && (
            <div className="flex items-center gap-3 mb-4 px-4 py-2.5 rounded-lg bg-primary/5 border border-primary/20 animate-fade-in">
              <span className="text-sm font-medium">{selectedIds.size} selected</span>
              <Button size="sm" variant="destructive" onClick={() => setConfirmBulkDelete(true)} disabled={bulkDeleting} className="gap-1.5 h-7 text-xs">
                {bulkDeleting ? <Loader2 size={12} className="animate-spin" aria-hidden="true" /> : <Trash2 size={12} aria-hidden="true" />}
                Delete Selected
              </Button>
              <button onClick={() => setSelectedIds(new Set())} aria-label="Clear selection" className="text-xs text-muted-foreground hover:text-foreground ml-auto transition-colors">Clear selection</button>
            </div>
          )}
          {filteredContacts.length > 1 && selectedIds.size === 0 && (
            <div className="flex items-center mb-3">
              <button onClick={() => setSelectedIds(new Set(filteredContacts.map(c => c.id)))} className="text-xs text-muted-foreground hover:text-foreground transition-colors">
                Select all ({filteredContacts.length})
              </button>
            </div>
          )}

          {paginatedContacts.length === 0 && filteredContacts.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-16 text-muted-foreground">
              <div className="w-16 h-16 rounded-2xl bg-muted/50 flex items-center justify-center mb-4">
                <UserCircle size={32} className="opacity-40" aria-hidden="true" />
              </div>
              <p className="text-sm font-medium">No contacts yet</p>
              <p className="text-xs mt-1 max-w-xs mx-auto">Track customers and leads. Contacts are automatically created when workflows interact with people.</p>
            </div>
          ) : (
            <div className="border rounded-xl overflow-hidden bg-card">
              <table className="w-full text-sm" role="table">
                <thead>
                  <tr className="border-b bg-muted/30">
                    <th scope="col" className="w-10 p-3 pl-4">
                      <input
                        type="checkbox"
                        checked={selectedIds.size > 0 && paginatedContacts.every(c => selectedIds.has(c.id))}
                        onChange={() => {
                          const allOnPage = paginatedContacts.map(c => c.id);
                          const allSelected = allOnPage.every(id => selectedIds.has(id));
                          setSelectedIds(prev => {
                            const next = new Set(prev);
                            allOnPage.forEach(id => allSelected ? next.delete(id) : next.add(id));
                            return next;
                          });
                        }}
                        aria-label="Select all contacts on this page"
                        className="w-4 h-4 rounded border-border accent-primary cursor-pointer"
                      />
                    </th>
                    <th scope="col" className="text-left p-3 pl-4 font-medium text-muted-foreground text-xs uppercase tracking-wider">Contact</th>
                    <th scope="col" className="text-left p-3 font-medium text-muted-foreground text-xs uppercase tracking-wider">Email</th>
                    <th scope="col" className="text-left p-3 font-medium text-muted-foreground text-xs uppercase tracking-wider">Company</th>
                    <th scope="col" className="text-left p-3 font-medium text-muted-foreground text-xs uppercase tracking-wider">Status</th>
                    <th scope="col" className="text-left p-3 font-medium text-muted-foreground text-xs uppercase tracking-wider">Created</th>
                  </tr>
                </thead>
                <tbody>
                  {paginatedContacts.map(c => (
                    <tr key={c.id} className="border-b last:border-0 hover:bg-muted/20 cursor-pointer transition-colors focus-within:bg-muted/20" onClick={() => setExpandedId(expandedId === c.id ? null : c.id)} onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setExpandedId(expandedId === c.id ? null : c.id); } }} tabIndex={0} aria-expanded={expandedId === c.id} role="row">
                      <td className="w-10 p-3 pl-4">
                        <input type="checkbox" checked={selectedIds.has(c.id)} onChange={() => {}} onClick={e => toggleSelect(c.id, e)} aria-label={`Select contact ${c.name}`} className="w-4 h-4 rounded border-border accent-primary cursor-pointer" />
                      </td>
                      <td className="p-3 pl-4">
                        <div className="flex items-center gap-3">
                          <div className={`w-8 h-8 rounded-full flex items-center justify-center text-xs font-semibold ${getAvatarColor(c.name)}`}>
                            {getInitials(c.name)}
                          </div>
                          <div>
                            <span className="font-medium text-foreground">{c.name}</span>
                            {c.title && <p className="text-xs text-muted-foreground">{c.title}</p>}
                          </div>
                        </div>
                      </td>
                      <td className="p-3 text-muted-foreground">{c.email || '-'}</td>
                      <td className="p-3 text-muted-foreground">{c.company_name || '-'}</td>
                      <td className="p-3">
                        <Badge variant="outline" className="text-xs rounded-full capitalize">{c.status || 'active'}</Badge>
                      </td>
                      <td className="p-3 text-muted-foreground text-xs">{c.created_at ? new Date(c.created_at).toLocaleDateString() : '-'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {/* Pagination */}
          {filteredContacts.length > CONTACTS_PAGE_SIZE && (
            <div className="flex items-center justify-between pt-2">
              <p className="text-xs text-muted-foreground">
                Showing {(safeContactsPage - 1) * CONTACTS_PAGE_SIZE + 1}–{Math.min(safeContactsPage * CONTACTS_PAGE_SIZE, filteredContacts.length)} of {filteredContacts.length} contacts
              </p>
              <nav className="flex items-center gap-1" aria-label="Contacts pagination">
                <Button variant="outline" size="sm" className="h-7 w-7 p-0" disabled={safeContactsPage <= 1} onClick={() => setContactsPage(1)} aria-label="First page">
                  <ChevronsLeft size={12} aria-hidden="true" />
                </Button>
                <Button variant="outline" size="sm" className="h-7 w-7 p-0" disabled={safeContactsPage <= 1} onClick={() => setContactsPage(p => p - 1)} aria-label="Previous page">
                  <ChevronLeft size={12} aria-hidden="true" />
                </Button>
                <span className="text-xs text-muted-foreground px-2">
                  {safeContactsPage} / {totalContactPages}
                </span>
                <Button variant="outline" size="sm" className="h-7 w-7 p-0" disabled={safeContactsPage >= totalContactPages} onClick={() => setContactsPage(p => p + 1)} aria-label="Next page">
                  <ChevronRight size={12} aria-hidden="true" />
                </Button>
                <Button variant="outline" size="sm" className="h-7 w-7 p-0" disabled={safeContactsPage >= totalContactPages} onClick={() => setContactsPage(totalContactPages)} aria-label="Last page">
                  <ChevronsRight size={12} aria-hidden="true" />
                </Button>
              </nav>
            </div>
          )}

          {expandedId && (() => {
            const c = contacts.find(x => x.id === expandedId);
            if (!c) return null;
            return (
              <Card className="p-5 space-y-3 rounded-xl border shadow-sm">
                <div className="flex items-center gap-3">
                  <div className={`w-12 h-12 rounded-full flex items-center justify-center text-sm font-semibold ${getAvatarColor(c.name)}`}>
                    {getInitials(c.name)}
                  </div>
                  <div>
                    <h3 className="font-semibold text-foreground">{c.name}</h3>
                    {c.title && <p className="text-xs text-muted-foreground">{c.title}</p>}
                  </div>
                </div>
                <div className="grid grid-cols-3 gap-4 text-sm">
                  <div className="flex items-center gap-2 p-2.5 rounded-lg bg-muted/30">
                    <Mail size={14} className="text-muted-foreground shrink-0" aria-hidden="true" />
                    <span className="text-muted-foreground truncate">{c.email || 'No email'}</span>
                  </div>
                  <div className="flex items-center gap-2 p-2.5 rounded-lg bg-muted/30">
                    <Phone size={14} className="text-muted-foreground shrink-0" aria-hidden="true" />
                    <span className="text-muted-foreground truncate">{c.phone || 'No phone'}</span>
                  </div>
                  <div className="flex items-center gap-2 p-2.5 rounded-lg bg-muted/30">
                    <Building2 size={14} className="text-muted-foreground shrink-0" aria-hidden="true" />
                    <span className="text-muted-foreground truncate">{c.company_name || 'No company'}</span>
                  </div>
                </div>
                {c.tags?.length > 0 && (
                  <div className="flex gap-1.5 flex-wrap">
                    {c.tags.map(t => <Badge key={t} variant="outline" className="text-xs rounded-full">{t}</Badge>)}
                  </div>
                )}
              </Card>
            );
          })()}
        </TabsContent>

        {/* Companies Tab */}
        <TabsContent value="companies" className="space-y-4">
          {companies.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-16 text-muted-foreground">
              <div className="w-16 h-16 rounded-2xl bg-muted/50 flex items-center justify-center mb-4">
                <Building2 size={32} className="opacity-40" aria-hidden="true" />
              </div>
              <p className="text-sm font-medium">No companies yet</p>
              <p className="text-xs mt-1 max-w-xs mx-auto text-center">Companies are created automatically when you add contacts with a company name. You can also import contacts via CSV from the Import page.</p>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {companies.map(co => (
                <Card key={co.id} className="p-5 rounded-xl hover:shadow-md hover:-translate-y-0.5 transition-all duration-200 cursor-pointer group">
                  <div className="flex items-center gap-3 mb-4">
                    <div className={`w-11 h-11 rounded-full flex items-center justify-center text-lg font-bold ${getAvatarColor(co.name)}`}>
                      {co.name[0]}
                    </div>
                    <div className="flex-1 min-w-0">
                      <h3 className="font-semibold text-sm text-foreground truncate">{co.name}</h3>
                      <p className="text-xs text-muted-foreground truncate">{co.industry || co.domain || 'Unknown industry'}</p>
                    </div>
                  </div>
                  <div className="flex items-center justify-between pt-3 border-t border-border/50">
                    <div className="flex items-center gap-1.5">
                      <Users size={12} className="text-muted-foreground" aria-hidden="true" />
                      <span className="text-xs text-muted-foreground">{co.contact_count || 0} contacts</span>
                    </div>
                    <Badge variant="outline" className="text-xs font-semibold rounded-full">
                      ${(co.total_deal_value || 0).toLocaleString()}
                    </Badge>
                  </div>
                </Card>
              ))}
            </div>
          )}
        </TabsContent>

        {/* Deals Tab -- Kanban Board */}
        <TabsContent value="deals" className="space-y-4">
          <div className="flex gap-4 overflow-x-auto pb-4 -mx-2 px-2">
            {STAGES.map(stage => (
              <div key={stage} className="min-w-[280px] flex-shrink-0">
                {/* Column Header */}
                <div className={`rounded-t-xl border border-b-0 px-4 py-3 ${STAGE_HEADER_BG[stage]}`}>
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <div className={`w-2.5 h-2.5 rounded-full ${STAGE_COLORS[stage]}`} aria-hidden="true" />
                      <span className="text-sm font-semibold capitalize text-foreground">{stage}</span>
                    </div>
                    <Badge className={`text-[10px] border px-2 py-0.5 font-medium ${STAGE_BADGE_STYLE[stage]}`}>
                      {dealsByStage[stage]?.length || 0}
                    </Badge>
                  </div>
                </div>
                {/* Column Body */}
                <div className="border rounded-b-xl bg-muted/20 p-2.5 space-y-2.5 min-h-[200px]">
                  {(dealsByStage[stage] || []).map(deal => (
                    <Card key={deal.id} className="p-3.5 rounded-xl cursor-grab active:cursor-grabbing hover:shadow-md hover:-translate-y-0.5 transition-all duration-200 border bg-card">
                      <h4 className="font-medium text-sm text-foreground mb-2">{deal.name}</h4>
                      <div className="flex items-center justify-between mb-2">
                        <span className="text-sm font-bold text-emerald-600 dark:text-emerald-400">${(deal.value ?? 0).toLocaleString()}</span>
                        <div className="flex items-center gap-1" aria-label={`Probability: ${deal.probability}%`}>
                          <div className="w-8 h-1.5 rounded-full bg-muted overflow-hidden" aria-hidden="true">
                            <div className="h-full rounded-full bg-primary/60" style={{ width: `${deal.probability}%` }} />
                          </div>
                          <span className="text-[10px] text-muted-foreground">{deal.probability}%</span>
                        </div>
                      </div>
                      {(deal.contact_name || deal.company_name) && (
                        <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
                          {deal.contact_name && (
                            <div className="flex items-center gap-1">
                              <div className={`w-4 h-4 rounded-full flex items-center justify-center text-[8px] font-semibold ${getAvatarColor(deal.contact_name)}`}>
                                {getInitials(deal.contact_name)}
                              </div>
                              <span>{deal.contact_name}</span>
                            </div>
                          )}
                          {deal.company_name && !deal.contact_name && (
                            <span className="flex items-center gap-1"><Building2 size={10} aria-hidden="true" /> {deal.company_name}</span>
                          )}
                        </div>
                      )}
                      {deal.expected_close_date && (
                        <p className="text-[10px] text-muted-foreground mt-1.5">Close: {new Date(deal.expected_close_date).toLocaleDateString()}</p>
                      )}
                    </Card>
                  ))}
                  {(dealsByStage[stage] || []).length === 0 && (
                    <div className="border border-dashed rounded-xl p-6 text-center text-xs text-muted-foreground bg-background/50">
                      No deals in this stage
                    </div>
                  )}
                </div>
              </div>
            ))}
          </div>
        </TabsContent>

        {/* Pipeline Tab */}
        <TabsContent value="pipeline" className="space-y-6">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <Card className="p-5 rounded-xl hover:shadow-md transition-shadow">
              <div className="flex items-center gap-2 mb-2">
                <div className="w-8 h-8 rounded-lg bg-blue-500/10 flex items-center justify-center">
                  <DollarSign size={16} className="text-blue-500" aria-hidden="true" />
                </div>
                <p className="text-sm text-muted-foreground">Total Pipeline</p>
              </div>
              <p className="text-2xl font-bold tracking-tight">${totalPipelineValue.toLocaleString()}</p>
            </Card>
            <Card className="p-5 rounded-xl hover:shadow-md transition-shadow">
              <div className="flex items-center gap-2 mb-2">
                <div className="w-8 h-8 rounded-lg bg-emerald-500/10 flex items-center justify-center">
                  <TrendingUp size={16} className="text-emerald-500" aria-hidden="true" />
                </div>
                <p className="text-sm text-muted-foreground">Won Deals</p>
              </div>
              <p className="text-2xl font-bold tracking-tight text-emerald-600 dark:text-emerald-400">${wonValue.toLocaleString()}</p>
            </Card>
            <Card className="p-5 rounded-xl hover:shadow-md transition-shadow">
              <div className="flex items-center gap-2 mb-2">
                <div className="w-8 h-8 rounded-lg bg-violet-500/10 flex items-center justify-center">
                  <Activity size={16} className="text-violet-500" aria-hidden="true" />
                </div>
                <p className="text-sm text-muted-foreground">Win Rate</p>
              </div>
              <p className="text-2xl font-bold tracking-tight">{winRate}%</p>
            </Card>
          </div>

          {/* Pipeline Stages Horizontal View */}
          <Card className="p-6 rounded-xl">
            <h3 className="font-semibold mb-1">Pipeline Stages</h3>
            <p className="text-xs text-muted-foreground mb-5">Deal distribution across stages</p>

            {/* Horizontal stage bar */}
            <div className="flex rounded-full overflow-hidden h-3 mb-6 bg-muted" role="img" aria-label={`Pipeline distribution: ${STAGES.filter(s => (dealsByStage[s]?.length || 0) > 0).map(s => `${s} ${dealsByStage[s]?.length || 0} deals`).join(', ')}`}>
              {STAGES.filter(s => (dealsByStage[s]?.length || 0) > 0).map(stage => {
                const count = dealsByStage[stage]?.length || 0;
                const total = deals.length || 1;
                return (
                  <div
                    key={stage}
                    className={`${STAGE_COLORS[stage]} transition-all duration-500 first:rounded-l-full last:rounded-r-full`}
                    style={{ width: `${(count / total) * 100}%` }}
                    title={`${stage}: ${count} deals`}
                    aria-hidden="true"
                  />
                );
              })}
            </div>

            <div className="space-y-3">
              {STAGES.map(stage => {
                const count = dealsByStage[stage]?.length || 0;
                const maxCount = Math.max(...STAGES.map(s => dealsByStage[s]?.length || 0), 1);
                const stageValue = (dealsByStage[stage] || []).reduce((s, d) => s + d.value, 0);
                return (
                  <div key={stage} className="flex items-center gap-3">
                    <div className="flex items-center gap-2 w-28">
                      <div className={`w-2 h-2 rounded-full ${STAGE_COLORS[stage]}`} aria-hidden="true" />
                      <span className="text-sm capitalize text-foreground">{stage}</span>
                    </div>
                    <div className="flex-1 h-2 bg-muted rounded-full overflow-hidden">
                      <div className={`h-full rounded-full ${STAGE_COLORS[stage]} transition-all duration-500`} style={{ width: `${(count / maxCount) * 100}%` }} />
                    </div>
                    <div className="flex items-center gap-3 w-36 justify-end">
                      <span className="text-xs text-muted-foreground">{count} deals</span>
                      <span className="text-xs font-medium text-foreground">${stageValue.toLocaleString()}</span>
                    </div>
                  </div>
                );
              })}
            </div>
          </Card>
        </TabsContent>
      </Tabs>

      {/* Bulk delete confirmation dialog */}
      {confirmBulkDelete && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 animate-fade-in" role="alertdialog" aria-modal="true" aria-label="Confirm bulk delete contacts" onClick={() => setConfirmBulkDelete(false)}>
          <Card className="w-full max-w-sm mx-4 p-6 space-y-4 shadow-xl" onClick={e => e.stopPropagation()}>
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-full bg-destructive/10 flex items-center justify-center">
                <Trash2 size={18} className="text-destructive" aria-hidden="true" />
              </div>
              <div>
                <p className="font-semibold text-sm">Delete {selectedIds.size} contact{selectedIds.size > 1 ? 's' : ''}?</p>
                <p className="text-xs text-muted-foreground">This action cannot be undone.</p>
              </div>
            </div>
            <div className="flex gap-2 justify-end">
              <Button variant="outline" size="sm" onClick={() => setConfirmBulkDelete(false)}>Cancel</Button>
              <Button variant="destructive" size="sm" onClick={handleBulkDelete}>
                <Trash2 size={14} className="mr-1.5" aria-hidden="true" /> Delete {selectedIds.size}
              </Button>
            </div>
          </Card>
        </div>
      )}
    </div>
  );
}
