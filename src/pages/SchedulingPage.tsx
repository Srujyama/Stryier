import { useEffect, useState } from 'react';
import { Calendar, Plus, Clock, Copy, Check, Trash2, ExternalLink, ChevronLeft, ChevronRight } from 'lucide-react';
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

const DEMO_BOOKINGS: Booking[] = [
  { id: 'b1', page_id: '', guest_name: 'Alice Johnson', guest_email: 'alice@example.com', start_time: '2025-01-16T10:00:00Z', end_time: '2025-01-16T10:30:00Z', status: 'confirmed' },
  { id: 'b2', page_id: '', guest_name: 'Bob Smith', guest_email: 'bob@startup.io', start_time: '2025-01-17T14:00:00Z', end_time: '2025-01-17T14:30:00Z', status: 'confirmed' },
  { id: 'b3', page_id: '', guest_name: 'Carol Davis', guest_email: 'carol@corp.com', start_time: '2025-01-20T11:00:00Z', end_time: '2025-01-20T11:30:00Z', status: 'pending' },
];

export default function SchedulingPage() {
  const [pages, setPages] = useState<SchedulingPageItem[]>([]);
  const [bookings, setBookings] = useState<Booking[]>(DEMO_BOOKINGS);
  const [loading, setLoading] = useState(true);
  const [showCreate, setShowCreate] = useState(false);
  const [editingPage, setEditingPage] = useState<SchedulingPageItem | null>(null);
  const [newPage, setNewPage] = useState({ name: '', slug: '', duration: 30, description: '' });
  const [availability, setAvailability] = useState<Record<string, { start: string; end: string }>>(DEFAULT_AVAILABILITY);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [viewMode, setViewMode] = useState<'list' | 'calendar'>('list');

  useEffect(() => {
    apiFetch<SchedulingPageItem[]>('/api/scheduling/pages').then(setPages).catch(() => {}).finally(() => setLoading(false));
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
      // fallback: add locally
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

  if (loading) return <div className="flex items-center justify-center h-64"><div className="w-6 h-6 border-2 border-zinc-500 border-t-transparent rounded-full animate-spin" /></div>;

  return (
    <div className="p-6 max-w-[1400px] mx-auto space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold text-foreground flex items-center gap-2"><Calendar size={24} /> Scheduling</h1>
          <p className="text-sm text-muted-foreground mt-1">Create booking pages and manage appointments</p>
        </div>
        <Button size="sm" onClick={() => setShowCreate(!showCreate)}><Plus size={14} className="mr-1" /> New Page</Button>
      </div>

      <Tabs defaultValue="pages">
        <TabsList>
          <TabsTrigger value="pages">Scheduling Pages</TabsTrigger>
          <TabsTrigger value="bookings">Bookings</TabsTrigger>
        </TabsList>

        <TabsContent value="pages" className="space-y-4">
          {showCreate && (
            <Card className="p-4 space-y-4 border-dashed">
              <h3 className="font-semibold text-sm">Create Scheduling Page</h3>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-xs text-muted-foreground">Name *</label>
                  <Input value={newPage.name} onChange={e => setNewPage(p => ({ ...p, name: e.target.value }))} placeholder="30min Meeting" className="h-9 mt-1" />
                </div>
                <div>
                  <label className="text-xs text-muted-foreground">URL Slug</label>
                  <Input value={newPage.slug} onChange={e => setNewPage(p => ({ ...p, slug: e.target.value }))} placeholder="30min" className="h-9 mt-1" />
                </div>
                <div>
                  <label className="text-xs text-muted-foreground">Duration (minutes)</label>
                  <Input type="number" value={newPage.duration} onChange={e => setNewPage(p => ({ ...p, duration: Number(e.target.value) }))} className="h-9 mt-1" />
                </div>
                <div>
                  <label className="text-xs text-muted-foreground">Description</label>
                  <Input value={newPage.description} onChange={e => setNewPage(p => ({ ...p, description: e.target.value }))} placeholder="A quick intro call" className="h-9 mt-1" />
                </div>
              </div>

              {/* Availability grid */}
              <div>
                <label className="text-xs text-muted-foreground mb-2 block">Availability</label>
                <div className="space-y-2">
                  {DAYS.map(day => {
                    const active = day in availability;
                    return (
                      <div key={day} className="flex items-center gap-3">
                        <button onClick={() => {
                          if (active) {
                            const next = { ...availability };
                            delete next[day];
                            setAvailability(next);
                          } else {
                            setAvailability(prev => ({ ...prev, [day]: { start: '09:00', end: '17:00' } }));
                          }
                        }} className={`w-5 h-5 rounded border flex items-center justify-center ${active ? 'bg-primary border-primary' : 'border-muted-foreground/30'}`}>
                          {active && <Check size={12} className="text-primary-foreground" />}
                        </button>
                        <span className="text-sm w-24 capitalize">{day}</span>
                        {active ? (
                          <div className="flex items-center gap-2">
                            <Input type="time" value={availability[day].start}
                              onChange={e => setAvailability(p => ({ ...p, [day]: { ...p[day], start: e.target.value } }))}
                              className="h-8 w-28 text-xs" />
                            <span className="text-xs text-muted-foreground">to</span>
                            <Input type="time" value={availability[day].end}
                              onChange={e => setAvailability(p => ({ ...p, [day]: { ...p[day], end: e.target.value } }))}
                              className="h-8 w-28 text-xs" />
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
                <Button size="sm" onClick={handleCreate}>Create</Button>
                <Button size="sm" variant="ghost" onClick={() => setShowCreate(false)}>Cancel</Button>
              </div>
            </Card>
          )}

          {pages.length === 0 && !showCreate && (
            <div className="text-center py-16 text-muted-foreground">
              <Calendar size={48} className="mx-auto mb-4 opacity-30" />
              <p className="text-sm">No scheduling pages yet. Create one to start accepting bookings.</p>
            </div>
          )}

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {pages.map(page => (
              <Card key={page.id} className="p-4 space-y-3">
                <div className="flex items-center justify-between">
                  <h3 className="font-semibold text-sm">{page.name}</h3>
                  <Badge variant={page.is_active ? 'default' : 'outline'} className="text-xs">{page.is_active ? 'Active' : 'Inactive'}</Badge>
                </div>
                <p className="text-xs text-muted-foreground">{page.description || 'No description'}</p>
                <div className="flex items-center gap-2 text-xs text-muted-foreground">
                  <Clock size={12} /> {page.duration} min
                  <span className="mx-1">|</span>
                  <span>/{page.slug}</span>
                </div>
                <div className="flex gap-2 pt-1">
                  <Button size="sm" variant="outline" className="flex-1 h-7 text-xs" onClick={() => copyEmbed(page)}>
                    {copiedId === page.id ? <><Check size={12} className="mr-1" /> Copied</> : <><Copy size={12} className="mr-1" /> Embed Code</>}
                  </Button>
                </div>
              </Card>
            ))}
          </div>
        </TabsContent>

        <TabsContent value="bookings" className="space-y-4">
          <div className="flex gap-2">
            <Button size="sm" variant={viewMode === 'list' ? 'default' : 'outline'} onClick={() => setViewMode('list')} className="h-8 text-xs">List</Button>
            <Button size="sm" variant={viewMode === 'calendar' ? 'default' : 'outline'} onClick={() => setViewMode('calendar')} className="h-8 text-xs">Calendar</Button>
          </div>

          {viewMode === 'list' ? (
            <div className="border rounded-lg overflow-hidden">
              <table className="w-full text-sm">
                <thead className="bg-muted/50">
                  <tr>
                    <th className="text-left p-3 font-medium">Guest</th>
                    <th className="text-left p-3 font-medium">Email</th>
                    <th className="text-left p-3 font-medium">Date & Time</th>
                    <th className="text-left p-3 font-medium">Status</th>
                  </tr>
                </thead>
                <tbody>
                  {bookings.map(b => (
                    <tr key={b.id} className="border-t">
                      <td className="p-3 font-medium">{b.guest_name}</td>
                      <td className="p-3 text-muted-foreground">{b.guest_email}</td>
                      <td className="p-3 text-muted-foreground">{new Date(b.start_time).toLocaleString()}</td>
                      <td className="p-3"><Badge variant={b.status === 'confirmed' ? 'default' : 'outline'} className="text-xs">{b.status}</Badge></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <Card className="p-4">
              <div className="grid grid-cols-7 gap-2 text-center">
                {['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map(d => (
                  <div key={d} className="text-xs font-medium text-muted-foreground py-2">{d}</div>
                ))}
                {Array.from({ length: 35 }, (_, i) => {
                  const day = i - 2; // offset
                  const booking = bookings.find(b => {
                    const d = new Date(b.start_time).getDate();
                    return d === day + 13;
                  });
                  return (
                    <div key={i} className={`aspect-square rounded-lg border flex flex-col items-center justify-center text-xs ${day >= 0 && day < 31 ? 'hover:bg-muted/30' : 'opacity-30'}`}>
                      {day >= 0 && day < 31 && <span>{day + 1}</span>}
                      {booking && <div className="w-1.5 h-1.5 rounded-full bg-primary mt-0.5" />}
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
