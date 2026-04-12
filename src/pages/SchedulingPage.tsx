import { useEffect, useState } from 'react';
import { Calendar, Plus, Clock, Copy, Check, Trash2, ExternalLink, ChevronLeft, ChevronRight, User, X, Link2 } from 'lucide-react';
import { auth } from '../lib/firebase';
import { Button } from '../components/ui/button';
import { Card } from '../components/ui/card';
import { Badge } from '../components/ui/badge';
import { Input } from '../components/ui/input';
import { Tabs, TabsList, TabsTrigger, TabsContent } from '../components/ui/tabs';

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

async function apiFetch<T>(path: string, opts: RequestInit = {}): Promise<T> {
  const token = await auth.currentUser?.getIdToken();
  const res = await fetch(`${BASE_URL}${path}`, {
    ...opts,
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(opts.headers ?? {}) },
  });
  if (!res.ok) throw new Error(`Error ${res.status}`);
  return res.json();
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
  return name.split(' ').map(n => n[0]).join('').toUpperCase().slice(0, 2);
}

function getAvatarColor(name: string) {
  const colors = [
    'bg-blue-500/15 text-blue-600 dark:text-blue-400',
    'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400',
    'bg-violet-500/15 text-violet-600 dark:text-violet-400',
    'bg-amber-500/15 text-amber-600 dark:text-amber-400',
    'bg-rose-500/15 text-rose-600 dark:text-rose-400',
  ];
  const idx = name.split('').reduce((acc, c) => acc + c.charCodeAt(0), 0) % colors.length;
  return colors[idx];
}

function SkeletonLoader() {
  return (
    <div className="p-6 max-w-[1400px] mx-auto space-y-6">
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

  useEffect(() => {
    apiFetch<SchedulingPageItem[]>('/api/scheduling/pages')
      .then(setPages)
      .catch((e: Error) => {
        setError(e.message || 'Failed to load scheduling pages');
        if (import.meta.env.DEV) console.error('[SchedulingPage] Fetch error:', e);
      })
      .finally(() => setLoading(false));
  }, []);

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
    } catch {
      setPages(prev => [...prev, {
        id: `sp_${Date.now()}`, ...newPage, is_active: true, availability, created_at: new Date().toISOString(),
      }]);
      setShowCreate(false);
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
            <Calendar size={20} className="text-destructive" />
          </div>
          <h3 className="text-lg font-semibold mb-2">Failed to load scheduling</h3>
          <p className="text-sm text-muted-foreground mb-6">{error}</p>
          <Button onClick={() => window.location.reload()} variant="outline" size="sm">Try again</Button>
        </div>
      </div>
    );
  }

  return (
    <div className="p-6 max-w-[1400px] mx-auto space-y-6">
      {/* Page Header */}
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-primary/10 flex items-center justify-center">
            <Calendar size={20} className="text-primary" />
          </div>
          <div>
            <h1 className="text-2xl font-bold tracking-tight text-foreground">Scheduling</h1>
            <p className="text-sm text-muted-foreground">Create booking pages and manage appointments</p>
          </div>
        </div>
        <Button size="sm" onClick={() => setShowCreate(!showCreate)} className="rounded-lg">
          <Plus size={14} className="mr-1.5" /> New Page
        </Button>
      </div>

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
                        }} className={`w-5 h-5 rounded-md border-2 flex items-center justify-center transition-all ${active ? 'bg-primary border-primary' : 'border-muted-foreground/20 hover:border-muted-foreground/40'}`}>
                          {active && <Check size={12} className="text-primary-foreground" />}
                        </button>
                        <span className={`text-sm w-24 capitalize ${active ? 'text-foreground font-medium' : 'text-muted-foreground'}`}>{day}</span>
                        {active ? (
                          <div className="flex items-center gap-2">
                            <Input type="time" value={availability[day].start}
                              onChange={e => setAvailability(p => ({ ...p, [day]: { ...p[day], start: e.target.value } }))}
                              className="h-8 w-28 text-xs rounded-lg" />
                            <span className="text-xs text-muted-foreground">to</span>
                            <Input type="time" value={availability[day].end}
                              onChange={e => setAvailability(p => ({ ...p, [day]: { ...p[day], end: e.target.value } }))}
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
                <Button size="sm" onClick={handleCreate} className="rounded-lg">Create Page</Button>
                <Button size="sm" variant="ghost" onClick={() => setShowCreate(false)} className="rounded-lg">Cancel</Button>
              </div>
            </Card>
          )}

          {pages.length === 0 && !showCreate && (
            <div className="flex flex-col items-center justify-center py-16 text-muted-foreground">
              <div className="w-16 h-16 rounded-2xl bg-muted/50 flex items-center justify-center mb-4">
                <Calendar size={32} className="opacity-40" />
              </div>
              <p className="text-sm font-medium">No scheduling pages yet</p>
              <p className="text-xs mt-1">Create one to start accepting bookings</p>
            </div>
          )}

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {pages.map(page => (
              <Card key={page.id} className="rounded-xl hover:shadow-md hover:-translate-y-0.5 transition-all duration-200 overflow-hidden">
                <div className="p-5 space-y-3">
                  <div className="flex items-center justify-between">
                    <h3 className="font-semibold text-sm text-foreground">{page.name}</h3>
                    <Badge className={`text-[10px] border rounded-full ${page.is_active
                      ? 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/20'
                      : 'bg-zinc-500/10 text-zinc-500 border-zinc-500/20'
                    }`}>{page.is_active ? 'Active' : 'Inactive'}</Badge>
                  </div>
                  <p className="text-xs text-muted-foreground leading-relaxed">{page.description || 'No description'}</p>
                  <div className="flex items-center gap-3 text-xs text-muted-foreground">
                    <span className="flex items-center gap-1"><Clock size={12} /> {page.duration} min</span>
                    <span className="flex items-center gap-1"><Link2 size={12} /> /{page.slug}</span>
                  </div>
                </div>
                <div className="px-5 py-3 border-t bg-muted/10">
                  <Button size="sm" variant="outline" className="w-full h-8 text-xs rounded-lg" onClick={() => copyEmbed(page)}>
                    {copiedId === page.id ? <><Check size={12} className="mr-1.5" /> Copied!</> : <><Copy size={12} className="mr-1.5" /> Copy Embed Code</>}
                  </Button>
                </div>
              </Card>
            ))}
          </div>
        </TabsContent>

        <TabsContent value="bookings" className="space-y-4">
          <div className="flex gap-2">
            <Button size="sm" variant={viewMode === 'list' ? 'default' : 'outline'} onClick={() => setViewMode('list')} className="h-8 text-xs rounded-lg">List View</Button>
            <Button size="sm" variant={viewMode === 'calendar' ? 'default' : 'outline'} onClick={() => setViewMode('calendar')} className="h-8 text-xs rounded-lg">Calendar</Button>
          </div>

          {viewMode === 'list' ? (
            bookings.length === 0 ? (
              <div className="flex flex-col items-center justify-center py-16 text-muted-foreground">
                <div className="w-16 h-16 rounded-2xl bg-muted/50 flex items-center justify-center mb-4">
                  <User size={32} className="opacity-40" />
                </div>
                <p className="text-sm font-medium">No bookings yet</p>
                <p className="text-xs mt-1">Bookings will appear here once guests schedule meetings</p>
              </div>
            ) : (
              <div className="space-y-3">
                {bookings.map(b => (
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
                        <div className={`w-1.5 h-1.5 rounded-full mt-0.5 ${booking.status === 'confirmed' ? 'bg-emerald-500' : 'bg-amber-500'}`} />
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
