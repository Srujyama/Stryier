import { useEffect, useState, useMemo } from 'react';
import { Users, Plus, Search, Building2, DollarSign, Activity, TrendingUp, ChevronDown, ChevronRight, Phone, Mail, MoreHorizontal, Trash2 } from 'lucide-react';
import { auth } from '../lib/firebase';
import { Button } from '../components/ui/button';
import { Card } from '../components/ui/card';
import { Badge } from '../components/ui/badge';
import { Input } from '../components/ui/input';
import { Tabs, TabsList, TabsTrigger, TabsContent } from '../components/ui/tabs';

const BASE_URL = import.meta.env.VITE_BACKEND_URL || 'https://stryda.ai';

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

async function apiFetch<T>(path: string, opts: RequestInit = {}): Promise<T> {
  const token = await auth.currentUser?.getIdToken();
  const res = await fetch(`${BASE_URL}${path}`, {
    ...opts,
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(opts.headers ?? {}) },
  });
  if (!res.ok) throw new Error(`Error ${res.status}`);
  return res.json();
}

const STAGES = ['lead', 'qualified', 'proposal', 'negotiation', 'won', 'lost'];
const STAGE_COLORS: Record<string, string> = {
  lead: 'bg-zinc-600', qualified: 'bg-blue-600', proposal: 'bg-indigo-600',
  negotiation: 'bg-amber-600', won: 'bg-emerald-600', lost: 'bg-red-600',
};

export default function CrmPage() {
  const [contacts, setContacts] = useState<Contact[]>([]);
  const [companies, setCompanies] = useState<Company[]>([]);
  const [deals, setDeals] = useState<Deal[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [showAddContact, setShowAddContact] = useState(false);
  const [newContact, setNewContact] = useState({ name: '', email: '', phone: '', company_name: '', title: '' });

  useEffect(() => {
    Promise.all([
      apiFetch<Contact[]>('/api/crm/contacts').catch(() => []),
      apiFetch<Company[]>('/api/crm/companies').catch(() => []),
      apiFetch<Deal[]>('/api/crm/deals').catch(() => []),
    ]).then(([c, co, d]) => { setContacts(c); setCompanies(co); setDeals(d); }).finally(() => setLoading(false));
  }, []);

  const filteredContacts = useMemo(() =>
    contacts.filter(c => c.name.toLowerCase().includes(search.toLowerCase()) || c.email.toLowerCase().includes(search.toLowerCase())),
    [contacts, search]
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
    if (!newContact.name.trim()) return;
    try {
      const c = await apiFetch<Contact>('/api/crm/contacts', { method: 'POST', body: JSON.stringify(newContact) });
      setContacts(prev => [c, ...prev]);
      setNewContact({ name: '', email: '', phone: '', company_name: '', title: '' });
      setShowAddContact(false);
    } catch {}
  };

  if (loading) return <div className="flex items-center justify-center h-64"><div className="w-6 h-6 border-2 border-zinc-500 border-t-transparent rounded-full animate-spin" /></div>;

  return (
    <div className="p-6 max-w-[1400px] mx-auto space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold text-foreground flex items-center gap-2"><Users size={24} /> CRM</h1>
          <p className="text-sm text-muted-foreground mt-1">Manage contacts, companies, deals, and pipeline</p>
        </div>
      </div>

      <Tabs defaultValue="contacts">
        <TabsList>
          <TabsTrigger value="contacts">Contacts</TabsTrigger>
          <TabsTrigger value="companies">Companies</TabsTrigger>
          <TabsTrigger value="deals">Deals</TabsTrigger>
          <TabsTrigger value="pipeline">Pipeline</TabsTrigger>
        </TabsList>

        {/* Contacts Tab */}
        <TabsContent value="contacts" className="space-y-4">
          <div className="flex items-center gap-3">
            <div className="relative flex-1 max-w-sm">
              <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
              <Input placeholder="Search contacts..." value={search} onChange={e => setSearch(e.target.value)} className="pl-9 h-9" />
            </div>
            <Button size="sm" onClick={() => setShowAddContact(!showAddContact)}><Plus size={14} className="mr-1" /> Add Contact</Button>
          </div>

          {showAddContact && (
            <Card className="p-4 space-y-3 border-dashed">
              <div className="grid grid-cols-2 gap-3">
                <Input placeholder="Name *" value={newContact.name} onChange={e => setNewContact(p => ({ ...p, name: e.target.value }))} className="h-9" />
                <Input placeholder="Email" value={newContact.email} onChange={e => setNewContact(p => ({ ...p, email: e.target.value }))} className="h-9" />
                <Input placeholder="Phone" value={newContact.phone} onChange={e => setNewContact(p => ({ ...p, phone: e.target.value }))} className="h-9" />
                <Input placeholder="Company" value={newContact.company_name} onChange={e => setNewContact(p => ({ ...p, company_name: e.target.value }))} className="h-9" />
                <Input placeholder="Title" value={newContact.title} onChange={e => setNewContact(p => ({ ...p, title: e.target.value }))} className="h-9" />
              </div>
              <div className="flex gap-2">
                <Button size="sm" onClick={handleAddContact}>Save</Button>
                <Button size="sm" variant="ghost" onClick={() => setShowAddContact(false)}>Cancel</Button>
              </div>
            </Card>
          )}

          <div className="border rounded-lg overflow-hidden">
            <table className="w-full text-sm">
              <thead className="bg-muted/50">
                <tr>
                  <th className="text-left p-3 font-medium">Name</th>
                  <th className="text-left p-3 font-medium">Email</th>
                  <th className="text-left p-3 font-medium">Company</th>
                  <th className="text-left p-3 font-medium">Status</th>
                  <th className="text-left p-3 font-medium">Created</th>
                </tr>
              </thead>
              <tbody>
                {filteredContacts.length === 0 && (
                  <tr><td colSpan={5} className="text-center p-8 text-muted-foreground">No contacts yet. Add your first contact above.</td></tr>
                )}
                {filteredContacts.map(c => (
                  <tr key={c.id} className="border-t hover:bg-muted/30 cursor-pointer" onClick={() => setExpandedId(expandedId === c.id ? null : c.id)}>
                    <td className="p-3 font-medium flex items-center gap-2">
                      {expandedId === c.id ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
                      {c.name}
                    </td>
                    <td className="p-3 text-muted-foreground">{c.email}</td>
                    <td className="p-3 text-muted-foreground">{c.company_name || '-'}</td>
                    <td className="p-3"><Badge variant="outline" className="text-xs">{c.status || 'active'}</Badge></td>
                    <td className="p-3 text-muted-foreground">{c.created_at ? new Date(c.created_at).toLocaleDateString() : '-'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {expandedId && (() => {
            const c = contacts.find(x => x.id === expandedId);
            if (!c) return null;
            return (
              <Card className="p-4 space-y-2">
                <h3 className="font-semibold">{c.name}</h3>
                <div className="grid grid-cols-3 gap-4 text-sm text-muted-foreground">
                  <span className="flex items-center gap-1"><Mail size={12} /> {c.email || 'No email'}</span>
                  <span className="flex items-center gap-1"><Phone size={12} /> {c.phone || 'No phone'}</span>
                  <span className="flex items-center gap-1"><Building2 size={12} /> {c.company_name || 'No company'}</span>
                </div>
                {c.tags?.length > 0 && <div className="flex gap-1">{c.tags.map(t => <Badge key={t} variant="outline" className="text-xs">{t}</Badge>)}</div>}
              </Card>
            );
          })()}
        </TabsContent>

        {/* Companies Tab */}
        <TabsContent value="companies" className="space-y-4">
          {companies.length === 0 ? (
            <div className="text-center p-12 text-muted-foreground">No companies yet. Companies are created automatically from contacts.</div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {companies.map(co => (
                <Card key={co.id} className="p-4 space-y-3">
                  <div className="flex items-center gap-3">
                    <div className="w-10 h-10 rounded-lg bg-muted flex items-center justify-center text-lg font-bold">{co.name[0]}</div>
                    <div>
                      <h3 className="font-semibold text-sm">{co.name}</h3>
                      <p className="text-xs text-muted-foreground">{co.industry || co.domain || 'Unknown industry'}</p>
                    </div>
                  </div>
                  <div className="flex justify-between text-sm">
                    <span className="text-muted-foreground">{co.contact_count || 0} contacts</span>
                    <span className="font-medium">${(co.total_deal_value || 0).toLocaleString()}</span>
                  </div>
                </Card>
              ))}
            </div>
          )}
        </TabsContent>

        {/* Deals Tab — Kanban Board */}
        <TabsContent value="deals" className="space-y-4">
          <div className="flex gap-3 overflow-x-auto pb-4">
            {STAGES.map(stage => (
              <div key={stage} className="min-w-[260px] flex-shrink-0 space-y-2">
                <div className="flex items-center gap-2 mb-3">
                  <div className={`w-2.5 h-2.5 rounded-full ${STAGE_COLORS[stage]}`} />
                  <span className="text-sm font-semibold capitalize">{stage}</span>
                  <Badge variant="outline" className="text-xs ml-auto">{dealsByStage[stage]?.length || 0}</Badge>
                </div>
                <div className="space-y-2">
                  {(dealsByStage[stage] || []).map(deal => (
                    <Card key={deal.id} className="p-3 space-y-1.5 cursor-grab active:cursor-grabbing hover:border-primary/50 transition-colors">
                      <h4 className="font-medium text-sm">{deal.name}</h4>
                      <div className="flex items-center justify-between">
                        <span className="text-sm font-semibold text-emerald-400">${deal.value.toLocaleString()}</span>
                        <span className="text-xs text-muted-foreground">{deal.probability}%</span>
                      </div>
                      {deal.contact_name && <p className="text-xs text-muted-foreground">{deal.contact_name}</p>}
                    </Card>
                  ))}
                  {(dealsByStage[stage] || []).length === 0 && (
                    <div className="border border-dashed rounded-lg p-4 text-center text-xs text-muted-foreground">No deals</div>
                  )}
                </div>
              </div>
            ))}
          </div>
        </TabsContent>

        {/* Pipeline Tab */}
        <TabsContent value="pipeline" className="space-y-6">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <Card className="p-4">
              <p className="text-sm text-muted-foreground">Total Pipeline</p>
              <p className="text-2xl font-bold mt-1">${totalPipelineValue.toLocaleString()}</p>
            </Card>
            <Card className="p-4">
              <p className="text-sm text-muted-foreground">Won Deals</p>
              <p className="text-2xl font-bold mt-1 text-emerald-400">${wonValue.toLocaleString()}</p>
            </Card>
            <Card className="p-4">
              <p className="text-sm text-muted-foreground">Win Rate</p>
              <p className="text-2xl font-bold mt-1">{winRate}%</p>
            </Card>
          </div>

          {/* Deals by stage chart (CSS bars) */}
          <Card className="p-4 space-y-4">
            <h3 className="font-semibold">Deals by Stage</h3>
            {STAGES.map(stage => {
              const count = dealsByStage[stage]?.length || 0;
              const maxCount = Math.max(...STAGES.map(s => dealsByStage[s]?.length || 0), 1);
              return (
                <div key={stage} className="flex items-center gap-3">
                  <span className="text-sm w-24 capitalize">{stage}</span>
                  <div className="flex-1 h-6 bg-muted rounded-full overflow-hidden">
                    <div className={`h-full rounded-full ${STAGE_COLORS[stage]} transition-all`} style={{ width: `${(count / maxCount) * 100}%` }} />
                  </div>
                  <span className="text-sm font-medium w-8 text-right">{count}</span>
                </div>
              );
            })}
          </Card>
        </TabsContent>
      </Tabs>
    </div>
  );
}
