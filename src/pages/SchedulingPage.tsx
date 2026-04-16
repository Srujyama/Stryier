import { useEffect, useState } from 'react';
import { Calendar, Plus, Clock, Copy, CopyPlus, Check, Trash2, ExternalLink, ChevronLeft, ChevronRight, User, X, Link2, Search, Loader2, ArrowUpDown, Download } from 'lucide-react';
import { guardDemo } from '../lib/demoGuard';
import { authedFetch as apiFetch } from '../lib/authedFetch';
import { Button } from '../components/ui/button';
import { Card } from '../components/ui/card';
import { Badge } from '../components/ui/badge';
import { Input } from '../components/ui/input';
import { Tabs, TabsList, TabsTrigger, TabsContent } from '../components/ui/tabs';
import { cn } from '../lib/utils';

const BASE_URL = import.meta.env.VITE_BACKEND_URL || 'https://stryda.ai';

interface SchedulingPageItem {
  id: string; name: string; slug: string; duration: number;
  description: string; is_active: boolean;
  availability: Record<string, { start: string; end: string }>;
  created_at: string;
}

interface Booking {
  id: string; page_id: string; guest_name: string; guest_email: string;
  start_time: string; end_time: string; status: string;
}


const DAYS = ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday'];
const DEFAULT_AVAILABILITY: Record<string, { start: string; end: string }> = {
  monday: { start: '09:00', end: '17:00' },
  tuesday: { start: '09:00', end: '17:00' },
  wednesday: { start: '09:00', end: '17:00' },
  thursday: { start: '09:00', end: '17:00' },
  friday: { start: '09:00', end: '17:00' },
};


const BOOKING_STATUS_STYLE: Record<string, string> = {
  confirmed: 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/20',
  pending: 'bg-amber-500/10 text-amber-600 dark:text-amber-400 border-amber-500/20',
  cancelled: 'bg-red-500/10 text-red-600 dark:text-red-400 border-red-500/20',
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
  ];
  if (!name) return colors[0];
  const idx = name.split('').reduce((acc, c) => acc + c.charCodeAt(0), 0) % colors.length;
  return colors[idx];
}

function SkeletonLoader() {
  return (
    <div className="p-4 sm:p-6 max-w-[1400px] mx-auto space-y-6">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 bg-muted rounded-xl animate-pulse" />
          <div className="space-y-2">
            <div className="h-6 w-32 bg-muted rounded-lg animate-pulse" />
            <div className="h-4 w-56 bg-muted rounded animate-pulse" />
          </div>
        </div>
      </div>
      <div className="grid grid-cols-3 gap-4">
        {[1, 2, 3].map(i => <div key={i} className="h-40 bg-muted rounded-xl animate-pulse" />)}
      </div>
    </div>
  );
}

export default function SchedulingPage() {
  const [pages, setPages] = useState<SchedulingPageItem[]>([]);
  const [bookings, setBookings] = useState<Booking[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [showCreate, setShowCreate] = useState(false);
  const [editingPage, setEditingPage] = useState<SchedulingPageItem | null>(null);
  const [newPage, setNewPage] = useState({ name: '', slug: '', duration: 30, description: '' });
  const [availability, setAvailability] = useState<Record<string, { start: string; end: string }>>(DEFAULT_AVAILABILITY);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [viewMode, setViewMode] = useState<'list' | 'calendar'>('list');

  const [searchQuery, setSearchQuery] = useState('');
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [duplicatingId, setDuplicatingId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  useEffect(() => {
    if (!confirmDeleteId) return;
    const handler = (e: KeyboardEvent) => { if (e.key === 'Escape') setConfirmDeleteId(null); };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [confirmDeleteId]);
  const [bookingsLoading, setBookingsLoading] = useState(false);
  const [pageStatusFilter, setPageStatusFilter] = useState<'all' | 'active' | 'inactive'>('all');
  const [pageSortBy, setPageSortBy] = useState<'newest' | 'name' | 'duration'>('newest');
  const [bookingStatusFilter, setBookingStatusFilter] = useState<'all' | 'confirmed' | 'pending' | 'cancelled'>('all');
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [bulkDeleting, setBulkDeleting] = useState(false);
  const [currentPage, setCurrentPage] = useState(1);
  const BOOKINGS_PAGE_SIZE = 15;

  const fetchData = () => {
    setLoading(true);
    setError(null);
    Promise.all([
      apiFetch<SchedulingPageItem[] | { pages: SchedulingPageItem[] }>('/api/scheduling/pages'),
      apiFetch<Booking[] | { bookings: Booking[] }>('/api/scheduling/bookings').catch((e: Error) => {
        if (import.meta.env.DEV) console.error('[SchedulingPage] Failed to load bookings:', e);
        setError(prev => prev || 'Failed to load bookings');
        return [] as Booking[];
      }),
    ])
      .then(([p, b]) => { setPages(Array.isArray(p) ? p : p.pages ?? []); setBookings(Array.isArray(b) ? b : b.bookings ?? []); })
      .catch((e: Error) => {
        setError(e.message || 'Failed to load scheduling pages');
        if (import.meta.env.DEV) console.error('[SchedulingPage] Fetch error:', e);
      })
      .finally(() => setLoading(false));
  };

  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { fetchData(); }, []);

  const activePageCount = pages.filter(p => p.is_active).length;
  const inactivePageCount = pages.filter(p => !p.is_active).length;

  const filteredPages = pages
    .filter(p => {
      if (pageStatusFilter === 'active' && !p.is_active) return false;
      if (pageStatusFilter === 'inactive' && p.is_active) return false;
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        return (p.name || '').toLowerCase().includes(q) || (p.description || '').toLowerCase().includes(q) || (p.slug || '').toLowerCase().includes(q);
      }
      return true;
    })
    .sort((a, b) => {
      if (pageSortBy === 'name') return a.name.localeCompare(b.name);
      if (pageSortBy === 'duration') return a.duration - b.duration;
      return (b.created_at || '').localeCompare(a.created_at || '');
    });

  const confirmedCount = bookings.filter(b => b.status === 'confirmed').length;
  const pendingCount = bookings.filter(b => b.status === 'pending').length;
  const cancelledCount = bookings.filter(b => b.status === 'cancelled').length;

  const filteredBookings = bookings
    .filter(b => {
      if (bookingStatusFilter !== 'all' && b.status !== bookingStatusFilter) return false;
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        return (b.guest_name || '').toLowerCase().includes(q) || (b.guest_email || '').toLowerCase().includes(q);
      }
      return true;
    });

  const totalBookingPages = Math.max(1, Math.ceil(filteredBookings.length / BOOKINGS_PAGE_SIZE));
  const safeCurrentPage = Math.min(currentPage, totalBookingPages);
  const paginatedBookings = filteredBookings.slice((safeCurrentPage - 1) * BOOKINGS_PAGE_SIZE, safeCurrentPage * BOOKINGS_PAGE_SIZE);

  useEffect(() => { setCurrentPage(1); }, [searchQuery, bookingStatusFilter]);

  const handleExportBookings = () => {
    const headers = ['Guest Name', 'Guest Email', 'Date', 'Start Time', 'End Time', 'Status', 'Page'];
    const rows = filteredBookings.map(b => {
      const pageName = pages.find(p => p.id === b.page_id)?.name || '';
      return [
        b.guest_name,
        b.guest_email,
        new Date(b.start_time).toLocaleDateString(),
        new Date(b.start_time).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
        new Date(b.end_time).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
        b.status,
        pageName,
      ];
    });
    const csv = [headers, ...rows].map(r => r.map(v => `"${String(v).replace(/"/g, '""')}"`).join(',')).join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `bookings_${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleDuplicate = async (page: SchedulingPageItem) => {
    if (!guardDemo('duplicate scheduling pages')) return;
    setDuplicatingId(page.id);
    try {
      await apiFetch<SchedulingPageItem>(`/api/scheduling/pages/${page.id}/duplicate`, {
        method: 'POST',
      });
      fetchData();
    } catch (e) {
      setError(`Failed to duplicate: ${(e as Error).message || 'Unknown error'}`);
    } finally {
      setDuplicatingId(null);
    }
  };

  const handleDelete = async (id: string) => {
    setDeletingId(id);
    setConfirmDeleteId(null);
    try {
      await apiFetch(`/api/scheduling/pages/${id}`, { method: 'DELETE' });
      setPages(prev => prev.filter(p => p.id !== id));
    } catch (e) {
      setError(`Failed to delete page: ${(e as Error).message || 'Unknown error'}`);
      if (import.meta.env.DEV) console.error('[SchedulingPage] Delete error:', e);
    } finally {
      setDeletingId(null);
    }
  };

  const toggleSelect = (id: string) => {
    setSelectedIds(prev => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id); else next.add(id);
      return next;
    });
  };

  const handleBulkDelete = async () => {
    if (!guardDemo('delete scheduling pages')) return;
    if (selectedIds.size === 0) return;
    setBulkDeleting(true);
    try {
      await Promise.all([...selectedIds].map(id =>
        apiFetch(`/api/scheduling/pages/${id}`, { method: 'DELETE' })
      ));
      setPages(prev => prev.filter(p => !selectedIds.has(p.id)));
      setSelectedIds(new Set());
    } catch (e) {
      setError(`Bulk delete failed: ${(e as Error).message || 'Unknown error'}`);
    } finally {
      setBulkDeleting(false);
    }
  };

  const handleCreate = async () => {
    if (!newPage.name) return;
    try {
      const p = await apiFetch<SchedulingPageItem>('/api/scheduling/pages', {
        method: 'POST',
        body: JSON.stringify({ ...newPage, availability }),
      });
      setPages(prev => [...prev, p]);
      setNewPage({ name: '', slug: '', duration: 30, description: '' });
      setShowCreate(false);
    } catch (e) {
      setError(`Failed to create page: ${(e as Error).message || 'Unknown error'}`);
    }
  };

  const copyEmbed = (page: SchedulingPageItem) => {
    const code = `<iframe src="${BASE_URL}/schedule/${page.slug}" width="100%" height="600" frameborder="0"></iframe>`;
    navigator.clipboard.writeText(code);
    setCopiedId(page.id);
    setTimeout(() => setCopiedId(null), 2000);
  };

  if (loading) return <SkeletonLoader />;

  if (error) {
    return (
      <div className="flex items-center justify-center h-[60vh]">
        <div className="text-center max-w-sm">
          <div className="w-12 h-12 rounded-full bg-destructive/10 flex items-center justify-center mx-auto mb-4">
            <Calendar size={20} className="text-destructive" aria-hidden="true" />
          </div>
          <h3 className="text-lg font-semibold mb-2">Failed to load scheduling</h3>
          <p className="text-sm text-muted-foreground mb-6" role="alert">{error}</p>
          <Button onClick={() => window.location.reload()} variant="outline" size="sm">Try again</Button>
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
            <Calendar size={20} className="text-primary" aria-hidden="true" />
          </div>
          <div>
            <h1 className="text-2xl font-bold tracking-tight text-foreground">Scheduling</h1>
            <p className="text-sm text-muted-foreground">Create booking pages and manage appointments</p>
          </div>
        </div>
        <Button size="sm" onClick={() => setShowCreate(!showCreate)} aria-label="Create new scheduling page" className="rounded-lg">
          <Plus size={14} className="mr-1.5" aria-hidden="true" /> New Page
        </Button>
      </div>

      {/* Search bar */}
      <div className="relative">
        <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
        <Input
          value={searchQuery}
          onChange={e => setSearchQuery(e.target.value)}
          placeholder="Search pages, bookings, or guests..."
          className="pl-9"
          aria-label="Search scheduling pages and bookings"
        />
      </div>

      {/* Delete confirmation dialog */}
      {confirmDeleteId && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50" onClick={() => setConfirmDeleteId(null)}>
          <div role="alertdialog" aria-modal="true" aria-labelledby="delete-scheduling-title" className="bg-card border border-border rounded-xl shadow-2xl w-full max-w-sm mx-4" onClick={e => e.stopPropagation()}>
            <div className="p-6">
              <div className="flex items-center gap-3 mb-4">
                <div className="w-10 h-10 rounded-full bg-destructive/10 flex items-center justify-center">
                  <Trash2 size={18} className="text-destructive" aria-hidden="true" />
                </div>
                <div>
                  <h2 id="delete-scheduling-title" className="text-lg font-semibold">Delete scheduling page</h2>
                  <p className="text-xs text-muted-foreground">
                    {pages.find(p => p.id === confirmDeleteId)?.name || 'This page'}
                  </p>
                </div>
              </div>
              <p className="text-sm text-muted-foreground mb-5">
                Are you sure? This will also cancel all future bookings for this page.
              </p>
              <div className="flex gap-2">
                <Button variant="destructive" onClick={() => handleDelete(confirmDeleteId)} className="flex-1">
                  <Trash2 size={14} aria-hidden="true" /> Delete
                </Button>
                <Button variant="outline" onClick={() => setConfirmDeleteId(null)} className="flex-1">Cancel</Button>
              </div>
            </div>
          </div>
        </div>
      )}

      <Tabs defaultValue="pages" className="space-y-6">
        <TabsList className="bg-muted/50 p-1 rounded-lg">
          <TabsTrigger value="pages" className="rounded-md text-sm data-[state=active]:shadow-sm">Scheduling Pages</TabsTrigger>
          <TabsTrigger value="bookings" className="rounded-md text-sm data-[state=active]:shadow-sm">Bookings</TabsTrigger>
        </TabsList>

        <TabsContent value="pages" className="space-y-4">
          {showCreate && (
            <Card className="p-5 space-y-5 border-dashed border-2 rounded-xl">
              <h3 className="font-semibold text-sm text-foreground">Create Scheduling Page</h3>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-xs text-muted-foreground mb-1 block font-medium">Name *</label>
                  <Input value={newPage.name} onChange={e => setNewPage(p => ({ ...p, name: e.target.value }))} placeholder="30min Meeting" className="h-9 mt-1 rounded-lg" />
                </div>
                <div>
                  <label className="text-xs text-muted-foreground mb-1 block font-medium">URL Slug</label>
                  <Input value={newPage.slug} onChange={e => setNewPage(p => ({ ...p, slug: e.target.value }))} placeholder="30min" className="h-9 mt-1 rounded-lg" />
                </div>
                <div>
                  <label className="text-xs text-muted-foreground mb-1 block font-medium">Duration (minutes)</label>
                  <Input type="number" value={newPage.duration} onChange={e => setNewPage(p => ({ ...p, duration: Number(e.target.value) }))} className="h-9 mt-1 rounded-lg" />
                </div>
                <div>
                  <label className="text-xs text-muted-foreground mb-1 block font-medium">Description</label>
                  <Input value={newPage.description} onChange={e => setNewPage(p => ({ ...p, description: e.target.value }))} placeholder="A quick intro call" className="h-9 mt-1 rounded-lg" />
                </div>
              </div>

              {/* Availability Grid */}
              <div>
                <label className="text-xs text-muted-foreground mb-3 block font-medium">Weekly Availability</label>
                <div className="border rounded-xl overflow-hidden">
                  {DAYS.map((day, idx) => {
                    const active = day in availability;
                    return (
                      <div key={day} className={`flex items-center gap-3 px-4 py-2.5 ${idx < DAYS.length - 1 ? 'border-b' : ''} ${active ? 'bg-card' : 'bg-muted/20'}`}>
                        <button onClick={() => {
                          if (active) {
                            const next = { ...availability };
                            delete next[day];
                            setAvailability(next);
                          } else {
                            setAvailability(prev => ({ ...prev, [day]: { start: '09:00', end: '17:00' } }));
                          }
                        }} role="checkbox" aria-checked={active} aria-label={`${day} availability`} className={`w-5 h-5 rounded-md border-2 flex items-center justify-center transition-all ${active ? 'bg-primary border-primary' : 'border-muted-foreground/20 hover:border-muted-foreground/40'}`}>
                          {active && <Check size={12} className="text-primary-foreground" aria-hidden="true" />}
                        </button>
                        <span className={`text-sm w-24 capitalize ${active ? 'text-foreground font-medium' : 'text-muted-foreground'}`}>{day}</span>
                        {active ? (
                          <div className="flex items-center gap-2">
                            <Input type="time" value={availability[day].start}
                              onChange={e => setAvailability(p => ({ ...p, [day]: { ...p[day], start: e.target.value } }))}
                              aria-label={`${day} start time`}
                              className="h-8 w-28 text-xs rounded-lg" />
                            <span className="text-xs text-muted-foreground">to</span>
                            <Input type="time" value={availability[day].end}
                              onChange={e => setAvailability(p => ({ ...p, [day]: { ...p[day], end: e.target.value } }))}
                              aria-label={`${day} end time`}
                              className="h-8 w-28 text-xs rounded-lg" />
                          </div>
                        ) : (
                          <span className="text-xs text-muted-foreground">Unavailable</span>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>

              <div className="flex gap-2">
                <Button size="sm" onClick={handleCreate} aria-label="Create scheduling page" className="rounded-lg">Create Page</Button>
                <Button size="sm" variant="ghost" onClick={() => setShowCreate(false)} aria-label="Cancel page creation" className="rounded-lg">Cancel</Button>
              </div>
            </Card>
          )}

          {/* Status filter + sort */}
          {pages.length > 0 && (
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-1" role="tablist" aria-label="Filter by status">
                {(['all', 'active', 'inactive'] as const).map(f => {
                  const count = f === 'all' ? pages.length : f === 'active' ? activePageCount : inactivePageCount;
                  if (f !== 'all' && count === 0) return null;
                  return (
                    <button key={f} onClick={() => setPageStatusFilter(f)}
                      role="tab" aria-selected={pageStatusFilter === f}
                      className={cn('px-3 py-1.5 text-xs rounded-lg font-medium transition-colors capitalize',
                        pageStatusFilter === f ? 'bg-foreground text-background' : 'text-muted-foreground hover:text-foreground hover:bg-muted'
                      )}>
                      {f} {count > 0 && <span className="ml-1 opacity-60">{count}</span>}
                    </button>
                  );
                })}
              </div>
              <div className="flex items-center gap-2">
                <span className="text-xs text-muted-foreground">{filteredPages.length} page{filteredPages.length !== 1 ? 's' : ''}</span>
                <div className="relative">
                  <ArrowUpDown size={12} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-muted-foreground pointer-events-none" aria-hidden="true" />
                  <select value={pageSortBy} onChange={e => setPageSortBy(e.target.value as typeof pageSortBy)} aria-label="Sort scheduling pages"
                    className="pl-7 pr-3 py-1.5 text-xs rounded-lg border bg-card text-foreground appearance-none cursor-pointer hover:border-foreground/20 transition-colors">
                    <option value="newest">Newest</option>
                    <option value="name">Name</option>
                    <option value="duration">Duration</option>
                  </select>
                </div>
              </div>
            </div>
          )}

          {pages.length === 0 && !showCreate && (
            <div className="flex flex-col items-center justify-center py-16 text-muted-foreground">
              <div className="w-16 h-16 rounded-2xl bg-muted/50 flex items-center justify-center mb-4">
                <Calendar size={32} className="opacity-40" aria-hidden="true" />
              </div>
              <p className="text-sm font-medium">No scheduling pages yet</p>
              <p className="text-xs mt-1 max-w-xs mx-auto">Create a booking page with your availability. Share the link and let people schedule time with you — like Calendly, built in.</p>
            </div>
          )}

          {filteredPages.length === 0 && pages.length > 0 && (
            <div className="text-center py-12">
              <Search size={24} className="mx-auto mb-3 text-muted-foreground/40" aria-hidden="true" />
              <p className="text-sm font-medium text-muted-foreground">No matching pages</p>
              <button onClick={() => { setSearchQuery(''); setPageStatusFilter('all'); }}
                className="text-xs text-primary hover:underline mt-2" aria-label="Clear search and status filters">Clear filters</button>
            </div>
          )}

          {selectedIds.size > 0 && (
            <div className="flex items-center gap-3 mb-4 px-4 py-2.5 rounded-lg bg-primary/5 border border-primary/20 animate-fade-in">
              <span className="text-sm font-medium">{selectedIds.size} selected</span>
              <Button size="sm" variant="destructive" onClick={handleBulkDelete} disabled={bulkDeleting} className="gap-1.5 h-7 text-xs">
                {bulkDeleting ? <Loader2 size={12} className="animate-spin" aria-hidden="true" /> : <Trash2 size={12} aria-hidden="true" />}
                Delete Selected
              </Button>
              <button onClick={() => setSelectedIds(new Set())} className="text-xs text-muted-foreground hover:text-foreground ml-auto transition-colors" aria-label="Clear selection">Clear</button>
            </div>
          )}
          {filteredPages.length > 1 && selectedIds.size === 0 && (
            <div className="flex items-center mb-3">
              <button onClick={() => setSelectedIds(new Set(filteredPages.map(p => p.id)))} className="text-xs text-muted-foreground hover:text-foreground transition-colors">
                Select all ({filteredPages.length})
              </button>
            </div>
          )}
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {filteredPages.map(page => (
              <Card key={page.id} className="group rounded-xl hover:shadow-md hover:-translate-y-0.5 transition-all duration-200 overflow-hidden">
                <div className="p-5 space-y-3">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2.5">
                      <input
                        type="checkbox"
                        checked={selectedIds.has(page.id)}
                        onChange={() => toggleSelect(page.id)}
                        aria-label={`Select scheduling page ${page.name}`}
                        className="w-4 h-4 rounded border-border accent-primary shrink-0 cursor-pointer"
                      />
                      <h3 className="font-semibold text-sm text-foreground">{page.name}</h3>
                    </div>
                    <Badge className={`text-[10px] border rounded-full ${page.is_active
                      ? 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/20'
                      : 'bg-zinc-500/10 text-zinc-500 border-zinc-500/20'
                    }`}>{page.is_active ? 'Active' : 'Inactive'}</Badge>
                  </div>
                  <p className="text-xs text-muted-foreground leading-relaxed">{page.description || 'No description'}</p>
                  <div className="flex items-center gap-3 text-xs text-muted-foreground">
                    <span className="flex items-center gap-1"><Clock size={12} aria-hidden="true" /> {page.duration} min</span>
                    <span className="flex items-center gap-1"><Link2 size={12} aria-hidden="true" /> /{page.slug}</span>
                  </div>
                </div>
                <div className="px-5 py-3 border-t bg-muted/10 flex items-center gap-2">
                  <Button size="sm" variant="outline" className="flex-1 h-8 text-xs rounded-lg" onClick={() => copyEmbed(page)}>
                    {copiedId === page.id ? <><Check size={12} className="mr-1.5" aria-hidden="true" /> Copied!</> : <><Copy size={12} className="mr-1.5" aria-hidden="true" /> Copy Embed Code</>}
                  </Button>
                  <Button size="sm" variant="outline" className="h-8 w-8 p-0 rounded-lg" onClick={() => window.open(`${BASE_URL}/schedule/${page.slug}`, '_blank')} title="Open public page" aria-label={`Open public page ${page.name}`}>
                    <ExternalLink size={12} aria-hidden="true" />
                  </Button>
                  <Button size="sm" variant="outline" className="h-8 w-8 p-0 rounded-lg text-muted-foreground hover:text-muted-foreground/80" onClick={() => handleDuplicate(page)} disabled={duplicatingId === page.id} aria-label={`Duplicate scheduling page ${page.name}`}>
                    {duplicatingId === page.id ? <Loader2 size={12} className="animate-spin" aria-hidden="true" /> : <CopyPlus size={12} aria-hidden="true" />}
                  </Button>
                  <Button size="sm" variant="outline" className="h-8 w-8 p-0 rounded-lg text-muted-foreground hover:text-destructive" onClick={() => setConfirmDeleteId(page.id)} disabled={deletingId === page.id} title="Delete" aria-label={`Delete scheduling page ${page.name}`}>
                    {deletingId === page.id ? <Loader2 size={12} className="animate-spin" aria-hidden="true" /> : <Trash2 size={12} aria-hidden="true" />}
                  </Button>
                </div>
              </Card>
            ))}
          </div>
        </TabsContent>

        <TabsContent value="bookings" className="space-y-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-1" role="tablist" aria-label="Filter bookings by status">
              {(['all', 'confirmed', 'pending', 'cancelled'] as const).map(f => {
                const count = f === 'all' ? bookings.length : f === 'confirmed' ? confirmedCount : f === 'pending' ? pendingCount : cancelledCount;
                if (f !== 'all' && count === 0) return null;
                return (
                  <button key={f} onClick={() => setBookingStatusFilter(f)}
                    role="tab" aria-selected={bookingStatusFilter === f}
                    className={cn('px-3 py-1.5 text-xs rounded-lg font-medium transition-colors capitalize',
                      bookingStatusFilter === f ? 'bg-foreground text-background' : 'text-muted-foreground hover:text-foreground hover:bg-muted'
                    )}>
                    {f} {count > 0 && <span className="ml-1 opacity-60">{count}</span>}
                  </button>
                );
              })}
            </div>
            <div className="flex gap-2">
              {filteredBookings.length > 0 && (
                <Button size="sm" variant="outline" onClick={handleExportBookings} className="h-8 text-xs rounded-lg">
                  <Download size={12} className="mr-1.5" aria-hidden="true" /> Export ({filteredBookings.length})
                </Button>
              )}
              <Button size="sm" variant={viewMode === 'list' ? 'default' : 'outline'} onClick={() => setViewMode('list')} className="h-8 text-xs rounded-lg">List View</Button>
              <Button size="sm" variant={viewMode === 'calendar' ? 'default' : 'outline'} onClick={() => setViewMode('calendar')} className="h-8 text-xs rounded-lg">Calendar</Button>
            </div>
          </div>

          {viewMode === 'list' ? (
            filteredBookings.length === 0 ? (
              <div className="flex flex-col items-center justify-center py-16 text-muted-foreground">
                <div className="w-16 h-16 rounded-2xl bg-muted/50 flex items-center justify-center mb-4">
                  <User size={32} className="opacity-40" aria-hidden="true" />
                </div>
                <p className="text-sm font-medium">No bookings yet</p>
                <p className="text-xs mt-1">Bookings will appear here once guests schedule meetings</p>
              </div>
            ) : (
              <>
              <div className="space-y-3">
                {paginatedBookings.map(b => (
                  <Card key={b.id} className="rounded-xl hover:shadow-md transition-all duration-200 overflow-hidden">
                    <div className="p-4 flex items-center gap-4">
                      {/* Avatar */}
                      <div className={`w-10 h-10 rounded-full flex items-center justify-center text-xs font-semibold shrink-0 ${getAvatarColor(b.guest_name)}`}>
                        {getInitials(b.guest_name)}
                      </div>

                      {/* Guest info */}
                      <div className="flex-1 min-w-0">
                        <p className="font-medium text-sm text-foreground">{b.guest_name}</p>
                        <p className="text-xs text-muted-foreground">{b.guest_email}</p>
                      </div>

                      {/* Time */}
                      <div className="text-right shrink-0">
                        <p className="text-sm font-medium text-foreground">
                          {new Date(b.start_time).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' })}
                        </p>
                        <p className="text-xs text-muted-foreground">
                          {new Date(b.start_time).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })} - {new Date(b.end_time).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })}
                        </p>
                      </div>

                      {/* Status */}
                      <Badge className={`text-[10px] border rounded-full capitalize shrink-0 ${BOOKING_STATUS_STYLE[b.status] || ''}`}>
                        {b.status}
                      </Badge>
                    </div>
                  </Card>
                ))}
              </div>
              {/* Pagination */}
              {totalBookingPages > 1 && (
                <nav aria-label="Bookings pagination" className="flex items-center justify-between pt-4">
                  <p className="text-xs text-muted-foreground">
                    Showing {(safeCurrentPage - 1) * BOOKINGS_PAGE_SIZE + 1}–{Math.min(safeCurrentPage * BOOKINGS_PAGE_SIZE, filteredBookings.length)} of {filteredBookings.length}
                  </p>
                  <div className="flex items-center gap-1">
                    <Button size="sm" variant="outline" className="h-7 w-7 p-0" disabled={safeCurrentPage <= 1} onClick={() => setCurrentPage(p => Math.max(1, p - 1))} aria-label="Previous page">
                      <ChevronLeft size={14} aria-hidden="true" />
                    </Button>
                    {Array.from({ length: totalBookingPages }, (_, i) => i + 1)
                      .filter(p => p === 1 || p === totalBookingPages || Math.abs(p - safeCurrentPage) <= 1)
                      .map((p, i, arr) => (
                        <span key={p} className="flex items-center">
                          {i > 0 && arr[i - 1] !== p - 1 && <span className="px-1 text-xs text-muted-foreground">…</span>}
                          <Button size="sm" variant={p === safeCurrentPage ? 'default' : 'outline'} className="h-7 w-7 p-0 text-xs" onClick={() => setCurrentPage(p)} aria-label={`Page ${p}`} aria-current={p === safeCurrentPage ? 'page' : undefined}>
                            {p}
                          </Button>
                        </span>
                      ))}
                    <Button size="sm" variant="outline" className="h-7 w-7 p-0" disabled={safeCurrentPage >= totalBookingPages} onClick={() => setCurrentPage(p => Math.min(totalBookingPages, p + 1))} aria-label="Next page">
                      <ChevronRight size={14} aria-hidden="true" />
                    </Button>
                  </div>
                </nav>
              )}
              </>
            )
          ) : (
            <Card className="p-5 rounded-xl">
              <div className="grid grid-cols-7 gap-2 text-center">
                {['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map(d => (
                  <div key={d} className="text-xs font-medium text-muted-foreground py-2 uppercase tracking-wider">{d}</div>
                ))}
                {Array.from({ length: 35 }, (_, i) => {
                  const day = i - 2;
                  const booking = bookings.find(b => {
                    const d = new Date(b.start_time).getDate();
                    return d === day + 13;
                  });
                  const isToday = day === 14;
                  return (
                    <div key={i} className={`aspect-square rounded-xl border flex flex-col items-center justify-center text-xs transition-all
                      ${day >= 0 && day < 31
                        ? isToday
                          ? 'bg-primary/5 border-primary/30 font-medium'
                          : 'hover:bg-muted/30 hover:border-primary/20 cursor-pointer'
                        : 'opacity-20'}`}>
                      {day >= 0 && day < 31 && <span className={isToday ? 'text-primary' : ''}>{day + 1}</span>}
                      {booking && (
                        <>
                          <div className={`w-1.5 h-1.5 rounded-full mt-0.5 ${booking.status === 'confirmed' ? 'bg-emerald-500' : 'bg-amber-500'}`} aria-hidden="true" />
                          <span className="sr-only">{booking.status === 'confirmed' ? 'Confirmed booking' : 'Pending booking'}</span>
                        </>
                      )}
                    </div>
                  );
                })}
              </div>
            </Card>
          )}
        </TabsContent>
      </Tabs>
    </div>
  );
}
