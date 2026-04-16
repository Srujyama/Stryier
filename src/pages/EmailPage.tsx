import { useState, useEffect } from 'react';
import { Mail, Plus, Search, Send, FileText, Users, ChevronLeft, ChevronRight, Star, Inbox, X, MailOpen, ArrowUpDown, Download, Trash2, Loader2, CheckCheck } from 'lucide-react';
import { Button } from '../components/ui/button';
import { Card } from '../components/ui/card';
import { Badge } from '../components/ui/badge';
import { Input } from '../components/ui/input';
import { Tabs, TabsList, TabsTrigger, TabsContent } from '../components/ui/tabs';
import { cn } from '../lib/utils';

interface EmailMsg {
  id: string; from: string; to: string; subject: string; body: string;
  is_read: boolean; is_starred: boolean; sent_at: string;
}

interface EmailTemplate {
  id: string; name: string; subject: string; body: string;
  variables: string[]; created_at: string;
}

interface Campaign {
  id: string; name: string; template_id: string; status: string;
  audience_count: number; sent_count: number; open_rate: number;
  scheduled_at: string | null; created_at: string;
}


function getInitials(email: string) {
  if (!email) return '??';
  const name = email.split('@')[0] || '';
  return name.slice(0, 2).toUpperCase() || '??';
}

function getAvatarColor(str: string) {
  const colors = [
    'bg-blue-500/15 text-blue-600 dark:text-blue-400',
    'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400',
    'bg-violet-500/15 text-violet-600 dark:text-violet-400',
    'bg-amber-500/15 text-amber-600 dark:text-amber-400',
    'bg-rose-500/15 text-rose-600 dark:text-rose-400',
  ];
  if (!str) return colors[0];
  const idx = str.split('').reduce((acc, c) => acc + c.charCodeAt(0), 0) % colors.length;
  return colors[idx];
}

const CAMPAIGN_STATUS_STYLE: Record<string, string> = {
  sent: 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/20',
  scheduled: 'bg-blue-500/10 text-blue-600 dark:text-blue-400 border-blue-500/20',
  draft: 'bg-zinc-500/10 text-zinc-600 dark:text-zinc-400 border-zinc-500/20',
};

export default function EmailPage() {
  const [inbox, setInbox] = useState<EmailMsg[]>([]);
  const [templates, setTemplates] = useState<EmailTemplate[]>([]);
  const [campaigns, setCampaigns] = useState<Campaign[]>([]);
  const [selectedEmail, setSelectedEmail] = useState<EmailMsg | null>(null);
  const [showCompose, setShowCompose] = useState(false);
  const [composeData, setComposeData] = useState({ to: '', subject: '', body: '' });
  const [searchQuery, setSearchQuery] = useState('');
  const [showNewTemplate, setShowNewTemplate] = useState(false);
  const [newTemplate, setNewTemplate] = useState({ name: '', subject: '', body: '' });
  const [showCampaignWizard, setShowCampaignWizard] = useState(false);
  const [campaignStep, setCampaignStep] = useState(0);
  const [newCampaign, setNewCampaign] = useState({ name: '', template_id: '', audience_filter: '', schedule: '' });
  const [inboxFilter, setInboxFilter] = useState<'all' | 'unread' | 'starred'>('all');
  const [inboxSortBy, setInboxSortBy] = useState<'newest' | 'oldest' | 'subject' | 'sender'>('newest');
  const [inboxPage, setInboxPage] = useState(1);
  const INBOX_PAGE_SIZE = 25;
  const [confirmDeleteTemplate, setConfirmDeleteTemplate] = useState<string | null>(null);
  const [confirmDeleteCampaign, setConfirmDeleteCampaign] = useState<string | null>(null);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());

  const toggleSelect = (id: string, e: React.MouseEvent) => {
    e.stopPropagation();
    setSelectedIds(prev => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id); else next.add(id);
      return next;
    });
  };

  const handleBulkDelete = () => {
    setInbox(prev => prev.filter(m => !selectedIds.has(m.id)));
    if (selectedEmail && selectedIds.has(selectedEmail.id)) setSelectedEmail(null);
    setSelectedIds(new Set());
  };

  const handleBulkMarkRead = () => {
    setInbox(prev => prev.map(m => selectedIds.has(m.id) ? { ...m, is_read: true } : m));
    setSelectedIds(new Set());
  };

  const filteredInbox = inbox.filter(e => {
    if (inboxFilter === 'unread' && e.is_read) return false;
    if (inboxFilter === 'starred' && !e.is_starred) return false;
    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase();
      return (e.subject ?? '').toLowerCase().includes(q) || (e.from ?? '').toLowerCase().includes(q);
    }
    return true;
  }).sort((a, b) => {
    switch (inboxSortBy) {
      case 'oldest': return (a.sent_at || '').localeCompare(b.sent_at || '');
      case 'subject': return (a.subject ?? '').localeCompare(b.subject ?? '');
      case 'sender': return (a.from ?? '').localeCompare(b.from ?? '');
      default: return (b.sent_at || '').localeCompare(a.sent_at || '');
    }
  });

  const inboxCounts = {
    all: inbox.length,
    unread: inbox.filter(e => !e.is_read).length,
    starred: inbox.filter(e => e.is_starred).length,
  };

  const totalInboxPages = Math.max(1, Math.ceil(filteredInbox.length / INBOX_PAGE_SIZE));
  const safeInboxPage = Math.min(inboxPage, totalInboxPages);
  const paginatedInbox = filteredInbox.slice(
    (safeInboxPage - 1) * INBOX_PAGE_SIZE,
    safeInboxPage * INBOX_PAGE_SIZE,
  );

  // Reset page when filters change
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { setInboxPage(1); }, [searchQuery, inboxFilter, inboxSortBy]);

  const handleExportInbox = () => {
    if (filteredInbox.length === 0) return;
    const headers = ['From', 'To', 'Subject', 'Read', 'Starred', 'Sent At'];
    const esc = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const rows = filteredInbox.map(e => [
      esc(e.from), esc(e.to), esc(e.subject),
      e.is_read ? 'Yes' : 'No',
      e.is_starred ? 'Yes' : 'No',
      esc(e.sent_at ? new Date(e.sent_at).toLocaleString() : ''),
    ].join(','));
    const csv = [headers.join(','), ...rows].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `emails-export-${new Date().toISOString().slice(0, 10)}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  };

  const handleDeleteTemplate = (id: string) => {
    setTemplates(prev => prev.filter(t => t.id !== id));
    setConfirmDeleteTemplate(null);
  };

  const handleDeleteCampaign = (id: string) => {
    setCampaigns(prev => prev.filter(c => c.id !== id));
    setConfirmDeleteCampaign(null);
  };

  const handleSendEmail = () => {
    if (!composeData.to || !composeData.subject) return;
    setShowCompose(false);
    setComposeData({ to: '', subject: '', body: '' });
  };

  const handleSaveTemplate = () => {
    if (!newTemplate.name) return;
    const vars = (newTemplate.body.match(/\{\{(\w+)\}\}/g) || []).map(v => v.replace(/\{|\}/g, ''));
    setTemplates(prev => [...prev, { id: `t${Date.now()}`, ...newTemplate, variables: vars, created_at: new Date().toISOString() }]);
    setNewTemplate({ name: '', subject: '', body: '' });
    setShowNewTemplate(false);
  };

  return (
    <div className="p-4 sm:p-6 max-w-[1400px] mx-auto space-y-6">
      {/* Page Header */}
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-primary/10 flex items-center justify-center">
            <Mail size={20} className="text-primary" aria-hidden="true" />
          </div>
          <div>
            <h1 className="text-2xl font-bold tracking-tight text-foreground">Email Center</h1>
            <p className="text-sm text-muted-foreground">Inbox, templates, and campaign management</p>
          </div>
        </div>
        <Button size="sm" onClick={() => setShowCompose(true)} className="rounded-lg" aria-label="Compose new email">
          <Plus size={14} className="mr-1.5" aria-hidden="true" /> Compose
        </Button>
      </div>

      {/* Compose Modal */}
      {showCompose && (
        <Card className="p-5 space-y-4 rounded-xl border-primary/30 shadow-lg">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold text-foreground">New Email</h3>
            <button onClick={() => setShowCompose(false)} aria-label="Close compose" className="w-6 h-6 rounded-md flex items-center justify-center hover:bg-muted transition-colors text-muted-foreground">
              <X size={14} aria-hidden="true" />
            </button>
          </div>
          <Input placeholder="To" value={composeData.to} onChange={e => setComposeData(p => ({ ...p, to: e.target.value }))} className="h-9 rounded-lg" aria-label="Recipient email address" />
          <Input placeholder="Subject" value={composeData.subject} onChange={e => setComposeData(p => ({ ...p, subject: e.target.value }))} className="h-9 rounded-lg" aria-label="Email subject" />
          <textarea value={composeData.body} onChange={e => setComposeData(p => ({ ...p, body: e.target.value }))}
            className="w-full h-40 bg-muted/20 border rounded-xl p-4 text-sm resize-none focus:outline-none focus:ring-2 focus:ring-primary/30 transition-all"
            placeholder="Write your message..." aria-label="Email body" />
          <div className="flex gap-2">
            <Button size="sm" onClick={handleSendEmail} className="rounded-lg" aria-label="Send email"><Send size={14} className="mr-1.5" aria-hidden="true" /> Send</Button>
            <Button size="sm" variant="ghost" onClick={() => setShowCompose(false)} className="rounded-lg" aria-label="Discard draft">Discard</Button>
          </div>
        </Card>
      )}

      <Tabs defaultValue="inbox" className="space-y-6">
        <TabsList className="bg-muted/50 p-1 rounded-lg">
          <TabsTrigger value="inbox" className="rounded-md text-sm data-[state=active]:shadow-sm">Inbox</TabsTrigger>
          <TabsTrigger value="sent" className="rounded-md text-sm data-[state=active]:shadow-sm">Sent</TabsTrigger>
          <TabsTrigger value="templates" className="rounded-md text-sm data-[state=active]:shadow-sm">Templates</TabsTrigger>
          <TabsTrigger value="campaigns" className="rounded-md text-sm data-[state=active]:shadow-sm">Campaigns</TabsTrigger>
        </TabsList>

        {/* Inbox */}
        <TabsContent value="inbox" className="space-y-4">
          <div className="flex items-center gap-3">
            <div className="relative max-w-sm flex-1">
              <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
              <Input placeholder="Search emails..." value={searchQuery} onChange={e => setSearchQuery(e.target.value)} className="pl-9 h-9 rounded-lg" aria-label="Search emails" />
            </div>
            <div className="relative">
              <select
                value={inboxSortBy}
                onChange={e => setInboxSortBy(e.target.value as typeof inboxSortBy)}
                aria-label="Sort emails"
                className="h-9 pl-8 pr-3 rounded-lg border bg-background text-sm text-foreground appearance-none cursor-pointer hover:border-muted-foreground/50 transition-colors"
              >
                <option value="newest">Newest</option>
                <option value="oldest">Oldest</option>
                <option value="subject">Subject A–Z</option>
                <option value="sender">Sender A–Z</option>
              </select>
              <ArrowUpDown size={13} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-muted-foreground pointer-events-none" aria-hidden="true" />
            </div>
            {filteredInbox.length > 0 && (
              <Button variant="outline" size="sm" className="h-9 gap-1.5" onClick={handleExportInbox} aria-label="Export emails as CSV">
                <Download size={14} aria-hidden="true" /> Export ({filteredInbox.length})
              </Button>
            )}
            <div className="flex gap-1">
              {([
                { key: 'all' as const, label: 'All', icon: Inbox, count: inboxCounts.all },
                { key: 'unread' as const, label: 'Unread', icon: MailOpen, count: inboxCounts.unread },
                { key: 'starred' as const, label: 'Starred', icon: Star, count: inboxCounts.starred },
              ]).map(tab => (
                <button
                  key={tab.key}
                  onClick={() => setInboxFilter(tab.key)}
                  aria-label={`Filter: ${tab.label} (${tab.count})`}
                  aria-pressed={inboxFilter === tab.key}
                  className={cn(
                    'px-2.5 py-1.5 text-xs font-medium rounded-lg transition-colors flex items-center gap-1.5',
                    inboxFilter === tab.key
                      ? 'bg-primary text-primary-foreground'
                      : 'bg-muted/50 text-muted-foreground hover:bg-muted hover:text-foreground',
                  )}
                >
                  <tab.icon size={12} aria-hidden="true" />
                  {tab.label}
                  {tab.count > 0 && (
                    <span className={cn(
                      'text-[10px] min-w-[16px] h-[16px] rounded-full flex items-center justify-center',
                      inboxFilter === tab.key ? 'bg-primary-foreground/20' : 'bg-muted-foreground/10',
                    )}>{tab.count}</span>
                  )}
                </button>
              ))}
            </div>
          </div>

          {/* Bulk action bar */}
          {selectedIds.size > 0 && (
            <div className="flex items-center gap-3 px-4 py-2.5 rounded-lg bg-primary/5 border border-primary/20 animate-fade-in">
              <span className="text-sm font-medium">{selectedIds.size} selected</span>
              <Button size="sm" variant="outline" onClick={handleBulkMarkRead} className="gap-1.5 h-7 text-xs">
                <CheckCheck size={12} aria-hidden="true" /> Mark Read
              </Button>
              <Button size="sm" variant="destructive" onClick={handleBulkDelete} className="gap-1.5 h-7 text-xs">
                <Trash2 size={12} aria-hidden="true" /> Delete
              </Button>
              <button onClick={() => setSelectedIds(new Set())} aria-label="Clear email selection" className="text-xs text-muted-foreground hover:text-foreground ml-auto transition-colors">Clear selection</button>
            </div>
          )}
          {filteredInbox.length > 1 && selectedIds.size === 0 && (
            <div className="flex items-center">
              <button onClick={() => setSelectedIds(new Set(filteredInbox.map(e => e.id)))} aria-label={`Select all ${filteredInbox.length} emails`} className="text-xs text-muted-foreground hover:text-foreground transition-colors">
                Select all ({filteredInbox.length})
              </button>
            </div>
          )}

          <div className="flex gap-4">
            {/* Email List */}
            <div className="flex-1 border rounded-xl overflow-hidden bg-card">
              {filteredInbox.length === 0 ? (
                <div className="flex flex-col items-center justify-center py-16 text-muted-foreground">
                  <div className="w-14 h-14 rounded-2xl bg-muted/50 flex items-center justify-center mb-3">
                    <Inbox size={24} className="opacity-40" aria-hidden="true" />
                  </div>
                  <p className="text-sm font-medium">
                    {searchQuery.trim()
                      ? `No emails matching "${searchQuery.trim()}"`
                      : inboxFilter === 'unread'
                        ? 'No unread emails'
                        : inboxFilter === 'starred'
                          ? 'No starred emails'
                          : 'Your inbox is empty'}
                  </p>
                </div>
              ) : (
                <div className="divide-y">
                  {paginatedInbox.map(email => (
                    <button key={email.id} onClick={() => {
                      setSelectedEmail(email);
                      if (!email.is_read) setInbox(prev => prev.map(m => m.id === email.id ? { ...m, is_read: true } : m));
                    }}
                      className={`w-full text-left p-4 hover:bg-muted/20 transition-colors flex items-center gap-3
                        ${selectedEmail?.id === email.id ? 'bg-primary/5' : ''}
                        ${!email.is_read ? 'border-l-2 border-l-primary' : 'border-l-2 border-l-transparent'}`}>
                      {/* Checkbox */}
                      <input type="checkbox" checked={selectedIds.has(email.id)} onChange={() => {}} onClick={e => toggleSelect(email.id, e)} aria-label={`Select email from ${email.from}`} className="w-4 h-4 rounded border-border accent-primary shrink-0 cursor-pointer" />

                      {/* Star */}
                      <button onClick={e => { e.stopPropagation(); setInbox(prev => prev.map(m => m.id === email.id ? { ...m, is_starred: !m.is_starred } : m)); }}
                        aria-label={email.is_starred ? `Unstar email from ${email.from}` : `Star email from ${email.from}`}
                        className={`shrink-0 ${email.is_starred ? 'text-amber-400' : 'text-muted-foreground/20 hover:text-muted-foreground/50'} transition-colors`}>
                        <Star size={14} fill={email.is_starred ? 'currentColor' : 'none'} aria-hidden="true" />
                      </button>

                      {/* Avatar */}
                      <div className={`w-8 h-8 rounded-full flex items-center justify-center text-xs font-semibold shrink-0 ${getAvatarColor(email.from)}`}>
                        {getInitials(email.from)}
                      </div>

                      {/* Content */}
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center justify-between gap-2">
                          <span className={`text-sm truncate ${!email.is_read ? 'font-semibold text-foreground' : 'text-muted-foreground'}`}>
                            {email.from}
                          </span>
                          <span className="text-[11px] text-muted-foreground shrink-0">
                            {new Date(email.sent_at).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}
                          </span>
                        </div>
                        <p className={`text-sm truncate ${!email.is_read ? 'font-medium text-foreground' : 'text-muted-foreground'}`}>
                          {email.subject}
                        </p>
                        <p className="text-xs text-muted-foreground/70 truncate mt-0.5">{(email.body ?? '').slice(0, 80)}</p>
                      </div>
                    </button>
                  ))}
                </div>
              )}
              {filteredInbox.length > INBOX_PAGE_SIZE && (
                <div className="flex items-center justify-between px-4 py-2.5 border-t text-xs text-muted-foreground">
                  <span>
                    {(safeInboxPage - 1) * INBOX_PAGE_SIZE + 1}–{Math.min(safeInboxPage * INBOX_PAGE_SIZE, filteredInbox.length)} of {filteredInbox.length}
                  </span>
                  <div className="flex items-center gap-1">
                    <Button variant="ghost" size="sm" disabled={safeInboxPage <= 1} onClick={() => setInboxPage(p => p - 1)} className="h-7 w-7 p-0" aria-label="Previous page">
                      <ChevronLeft size={14} aria-hidden="true" />
                    </Button>
                    <span className="px-2">{safeInboxPage} / {totalInboxPages}</span>
                    <Button variant="ghost" size="sm" disabled={safeInboxPage >= totalInboxPages} onClick={() => setInboxPage(p => p + 1)} className="h-7 w-7 p-0" aria-label="Next page">
                      <ChevronRight size={14} aria-hidden="true" />
                    </Button>
                  </div>
                </div>
              )}
            </div>

            {/* Email Detail */}
            {selectedEmail && (
              <Card className="w-[420px] shrink-0 rounded-xl overflow-hidden">
                <div className="p-4 border-b bg-muted/20">
                  <div className="flex items-center justify-between mb-2">
                    <h3 className="font-semibold text-sm text-foreground">{selectedEmail.subject}</h3>
                    <button onClick={() => setSelectedEmail(null)} aria-label="Close email detail" className="w-6 h-6 rounded-md flex items-center justify-center hover:bg-muted transition-colors text-muted-foreground">
                      <X size={14} aria-hidden="true" />
                    </button>
                  </div>
                  <div className="flex items-center gap-2">
                    <div className={`w-7 h-7 rounded-full flex items-center justify-center text-[10px] font-semibold ${getAvatarColor(selectedEmail.from)}`}>
                      {getInitials(selectedEmail.from)}
                    </div>
                    <div>
                      <p className="text-xs font-medium text-foreground">{selectedEmail.from}</p>
                      <p className="text-[10px] text-muted-foreground">{new Date(selectedEmail.sent_at).toLocaleString()}</p>
                    </div>
                  </div>
                </div>
                <div className="p-4">
                  <div className="text-sm whitespace-pre-wrap text-muted-foreground leading-relaxed">{selectedEmail.body}</div>
                </div>
              </Card>
            )}
          </div>
        </TabsContent>

        {/* Sent */}
        <TabsContent value="sent">
          <div className="flex flex-col items-center justify-center py-16 text-muted-foreground">
            <div className="w-16 h-16 rounded-2xl bg-muted/50 flex items-center justify-center mb-4">
              <Send size={28} className="opacity-30" aria-hidden="true" />
            </div>
            <p className="text-sm font-medium">No sent emails yet</p>
            <p className="text-xs mt-1">Compose and send your first email</p>
          </div>
        </TabsContent>

        {/* Templates */}
        <TabsContent value="templates" className="space-y-4">
          <Button size="sm" onClick={() => setShowNewTemplate(!showNewTemplate)} className="rounded-lg">
            <Plus size={14} className="mr-1.5" aria-hidden="true" /> New Template
          </Button>

          {showNewTemplate && (
            <Card className="p-5 space-y-4 border-dashed border-2 rounded-xl">
              <h3 className="text-sm font-semibold text-foreground">Create Template</h3>
              <Input placeholder="Template name" aria-label="Template name" value={newTemplate.name} onChange={e => setNewTemplate(p => ({ ...p, name: e.target.value }))} className="h-9 rounded-lg" />
              <Input placeholder="Subject (use {{variable}} for placeholders)" aria-label="Template subject" value={newTemplate.subject} onChange={e => setNewTemplate(p => ({ ...p, subject: e.target.value }))} className="h-9 rounded-lg" />
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="text-xs text-muted-foreground mb-1.5 block font-medium">Body</label>
                  <textarea value={newTemplate.body} onChange={e => setNewTemplate(p => ({ ...p, body: e.target.value }))}
                    aria-label="Template body"
                    className="w-full h-40 bg-muted/20 border rounded-xl p-4 text-sm font-mono resize-none focus:outline-none focus:ring-2 focus:ring-primary/30 transition-all"
                    placeholder="Email body (use {{variable}} for placeholders)..." />
                </div>
                <div>
                  <label className="text-xs text-muted-foreground mb-1.5 block font-medium">Preview</label>
                  <div className="h-40 border rounded-xl p-4 text-sm bg-muted/10 overflow-auto whitespace-pre-wrap text-muted-foreground">
                    {newTemplate.body || 'Your preview will appear here...'}
                  </div>
                </div>
              </div>
              <div className="flex gap-2">
                <Button size="sm" onClick={handleSaveTemplate} className="rounded-lg">Save Template</Button>
                <Button size="sm" variant="ghost" onClick={() => setShowNewTemplate(false)} className="rounded-lg">Cancel</Button>
              </div>
            </Card>
          )}

          {templates.length === 0 && !showNewTemplate ? (
            <div className="flex flex-col items-center justify-center py-16 text-muted-foreground">
              <div className="w-14 h-14 rounded-2xl bg-muted/50 flex items-center justify-center mb-3">
                <FileText size={24} className="opacity-40" aria-hidden="true" />
              </div>
              <p className="text-sm font-medium">No templates yet</p>
              <p className="text-xs mt-1">Create reusable email templates with variables</p>
            </div>
          ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {templates.map(t => (
              <Card key={t.id} className="rounded-xl hover:shadow-md hover:-translate-y-0.5 transition-all duration-200 overflow-hidden">
                <div className="p-5 space-y-3">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <div className="w-8 h-8 rounded-lg bg-primary/10 flex items-center justify-center">
                        <FileText size={14} className="text-primary" aria-hidden="true" />
                      </div>
                      <h3 className="font-semibold text-sm text-foreground">{t.name}</h3>
                    </div>
                  </div>
                  <p className="text-xs text-muted-foreground">Subject: {t.subject}</p>
                  <div className="flex gap-1.5 flex-wrap">
                    {t.variables.map(v => (
                      <Badge key={v} variant="outline" className="text-[10px] rounded-full font-mono">{`{{${v}}}`}</Badge>
                    ))}
                  </div>
                  <p className="text-xs text-muted-foreground line-clamp-2 leading-relaxed">{t.body}</p>
                </div>
                <div className="px-5 py-3 border-t bg-muted/10 flex items-center justify-end">
                  <Button variant="ghost" size="sm" onClick={() => setConfirmDeleteTemplate(t.id)} aria-label={`Delete template ${t.name}`} className="h-7 w-7 p-0 text-muted-foreground hover:text-destructive">
                    <Trash2 size={12} aria-hidden="true" />
                  </Button>
                </div>
              </Card>
            ))}
          </div>
          )}
        </TabsContent>

        {/* Campaigns */}
        <TabsContent value="campaigns" className="space-y-4">
          <Button size="sm" onClick={() => { setShowCampaignWizard(true); setCampaignStep(0); }} className="rounded-lg">
            <Plus size={14} className="mr-1.5" aria-hidden="true" /> New Campaign
          </Button>

          {showCampaignWizard && (
            <Card className="p-5 space-y-4 border-dashed border-2 rounded-xl">
              <h3 className="text-sm font-semibold text-foreground">Create Campaign</h3>
              {/* Step indicators */}
              <div className="flex items-center gap-2 mb-2">
                {['Name', 'Template', 'Audience', 'Schedule'].map((step, i) => (
                  <div key={step} className="flex items-center gap-1.5">
                    <div className={`w-7 h-7 rounded-full flex items-center justify-center text-xs font-medium transition-all
                      ${campaignStep >= i
                        ? 'bg-primary text-primary-foreground shadow-sm'
                        : 'bg-muted text-muted-foreground'}`}>
                      {i + 1}
                    </div>
                    <span className={`text-xs ${campaignStep >= i ? 'text-foreground font-medium' : 'text-muted-foreground'}`}>{step}</span>
                    {i < 3 && <ChevronRight size={12} className="text-muted-foreground/30 mx-1" aria-hidden="true" />}
                  </div>
                ))}
              </div>

              {campaignStep === 0 && (
                <Input placeholder="Campaign name" aria-label="Campaign name" value={newCampaign.name} onChange={e => setNewCampaign(p => ({ ...p, name: e.target.value }))} className="h-9 rounded-lg" />
              )}
              {campaignStep === 1 && (
                <select value={newCampaign.template_id} onChange={e => setNewCampaign(p => ({ ...p, template_id: e.target.value }))}
                  aria-label="Select campaign template"
                  className="w-full h-9 rounded-lg border bg-background px-3 text-sm focus:outline-none focus:ring-2 focus:ring-primary/30">
                  <option value="">Select template...</option>
                  {templates.map(t => <option key={t.id} value={t.id}>{t.name}</option>)}
                </select>
              )}
              {campaignStep === 2 && (
                <Input placeholder="Audience filter (e.g. tag:customer)" aria-label="Audience filter" value={newCampaign.audience_filter} onChange={e => setNewCampaign(p => ({ ...p, audience_filter: e.target.value }))} className="h-9 rounded-lg" />
              )}
              {campaignStep === 3 && (
                <Input type="datetime-local" aria-label="Campaign schedule date and time" value={newCampaign.schedule} onChange={e => setNewCampaign(p => ({ ...p, schedule: e.target.value }))} className="h-9 rounded-lg" />
              )}

              <div className="flex gap-2">
                {campaignStep > 0 && <Button size="sm" variant="outline" onClick={() => setCampaignStep(s => s - 1)} className="rounded-lg">Back</Button>}
                {campaignStep < 3 ? (
                  <Button size="sm" onClick={() => setCampaignStep(s => s + 1)} className="rounded-lg">Next</Button>
                ) : (
                  <Button size="sm" onClick={() => {
                    setCampaigns(prev => [...prev, {
                      id: `c${Date.now()}`, name: newCampaign.name, template_id: newCampaign.template_id,
                      status: 'scheduled', audience_count: 0, sent_count: 0, open_rate: 0,
                      scheduled_at: newCampaign.schedule || null, created_at: new Date().toISOString(),
                    }]);
                    setShowCampaignWizard(false);
                    setNewCampaign({ name: '', template_id: '', audience_filter: '', schedule: '' });
                  }} className="rounded-lg">Create Campaign</Button>
                )}
                <Button size="sm" variant="ghost" onClick={() => setShowCampaignWizard(false)} className="rounded-lg">Cancel</Button>
              </div>
            </Card>
          )}

          {campaigns.length === 0 && !showCampaignWizard ? (
            <div className="flex flex-col items-center justify-center py-16 text-muted-foreground">
              <div className="w-14 h-14 rounded-2xl bg-muted/50 flex items-center justify-center mb-3">
                <Users size={24} className="opacity-40" aria-hidden="true" />
              </div>
              <p className="text-sm font-medium">No campaigns yet</p>
              <p className="text-xs mt-1">Create your first email campaign to reach your audience</p>
            </div>
          ) : campaigns.length > 0 && (
          <div className="border rounded-xl overflow-hidden bg-card">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b bg-muted/30">
                  <th className="text-left p-3 pl-4 font-medium text-muted-foreground text-xs uppercase tracking-wider">Campaign</th>
                  <th className="text-left p-3 font-medium text-muted-foreground text-xs uppercase tracking-wider">Status</th>
                  <th className="text-left p-3 font-medium text-muted-foreground text-xs uppercase tracking-wider">Audience</th>
                  <th className="text-left p-3 font-medium text-muted-foreground text-xs uppercase tracking-wider">Sent</th>
                  <th className="text-left p-3 font-medium text-muted-foreground text-xs uppercase tracking-wider">Open Rate</th>
                  <th className="text-left p-3 font-medium text-muted-foreground text-xs uppercase tracking-wider">Scheduled</th>
                  <th className="p-3 w-10"></th>
                </tr>
              </thead>
              <tbody>
                {campaigns.map(c => (
                  <tr key={c.id} className="border-b last:border-0 hover:bg-muted/20 transition-colors">
                    <td className="p-3 pl-4 font-medium text-foreground">{c.name}</td>
                    <td className="p-3">
                      <Badge className={`text-[10px] border rounded-full capitalize ${CAMPAIGN_STATUS_STYLE[c.status] || ''}`}>
                        {c.status}
                      </Badge>
                    </td>
                    <td className="p-3 text-muted-foreground">{c.audience_count.toLocaleString()}</td>
                    <td className="p-3 text-muted-foreground">{c.sent_count.toLocaleString()}</td>
                    <td className="p-3">
                      <div className="flex items-center gap-2">
                        <div className="w-12 h-1.5 rounded-full bg-muted overflow-hidden">
                          <div className="h-full rounded-full bg-emerald-500" style={{ width: `${Math.min(c.open_rate, 100)}%` }} />
                        </div>
                        <span className="text-xs text-muted-foreground">{c.open_rate}%</span>
                      </div>
                    </td>
                    <td className="p-3 text-muted-foreground text-xs">{c.scheduled_at ? new Date(c.scheduled_at).toLocaleString() : '-'}</td>
                    <td className="p-3">
                      <Button variant="ghost" size="sm" onClick={() => setConfirmDeleteCampaign(c.id)} aria-label={`Delete campaign ${c.name}`} className="h-7 w-7 p-0 text-muted-foreground hover:text-destructive">
                        <Trash2 size={12} aria-hidden="true" />
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          )}
        </TabsContent>
      </Tabs>

      {/* Delete template confirmation */}
      {confirmDeleteTemplate && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50" onClick={() => setConfirmDeleteTemplate(null)} onKeyDown={e => { if (e.key === 'Escape') setConfirmDeleteTemplate(null); }} role="presentation">
          <div role="alertdialog" aria-modal="true" aria-labelledby="delete-template-title" className="bg-card border border-border rounded-xl shadow-2xl w-full max-w-sm mx-4" onClick={e => e.stopPropagation()}>
            <div className="p-6">
              <div className="flex items-center gap-3 mb-4">
                <div className="w-10 h-10 rounded-full bg-destructive/10 flex items-center justify-center">
                  <Trash2 size={18} className="text-destructive" aria-hidden="true" />
                </div>
                <div>
                  <h2 id="delete-template-title" className="text-lg font-semibold">Delete template</h2>
                  <p className="text-xs text-muted-foreground">{templates.find(t => t.id === confirmDeleteTemplate)?.name || 'This template'}</p>
                </div>
              </div>
              <p className="text-sm text-muted-foreground mb-5">Are you sure? This cannot be undone.</p>
              <div className="flex gap-2">
                <Button variant="destructive" onClick={() => handleDeleteTemplate(confirmDeleteTemplate)} className="flex-1"><Trash2 size={14} aria-hidden="true" /> Delete</Button>
                <Button variant="outline" onClick={() => setConfirmDeleteTemplate(null)} className="flex-1">Cancel</Button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Delete campaign confirmation */}
      {confirmDeleteCampaign && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50" onClick={() => setConfirmDeleteCampaign(null)} onKeyDown={e => { if (e.key === 'Escape') setConfirmDeleteCampaign(null); }} role="presentation">
          <div role="alertdialog" aria-modal="true" aria-labelledby="delete-campaign-title" className="bg-card border border-border rounded-xl shadow-2xl w-full max-w-sm mx-4" onClick={e => e.stopPropagation()}>
            <div className="p-6">
              <div className="flex items-center gap-3 mb-4">
                <div className="w-10 h-10 rounded-full bg-destructive/10 flex items-center justify-center">
                  <Trash2 size={18} className="text-destructive" aria-hidden="true" />
                </div>
                <div>
                  <h2 id="delete-campaign-title" className="text-lg font-semibold">Delete campaign</h2>
                  <p className="text-xs text-muted-foreground">{campaigns.find(c => c.id === confirmDeleteCampaign)?.name || 'This campaign'}</p>
                </div>
              </div>
              <p className="text-sm text-muted-foreground mb-5">Are you sure? This cannot be undone.</p>
              <div className="flex gap-2">
                <Button variant="destructive" onClick={() => handleDeleteCampaign(confirmDeleteCampaign)} className="flex-1"><Trash2 size={14} aria-hidden="true" /> Delete</Button>
                <Button variant="outline" onClick={() => setConfirmDeleteCampaign(null)} className="flex-1">Cancel</Button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
