import { useEffect, useState } from 'react';
import { Mail, Plus, Search, Send, Clock, FileText, Users, ChevronRight, Star, Paperclip, Trash2 } from 'lucide-react';
import { auth } from '../lib/firebase';
import { Button } from '../components/ui/button';
import { Card } from '../components/ui/card';
import { Badge } from '../components/ui/badge';
import { Input } from '../components/ui/input';
import { Tabs, TabsList, TabsTrigger, TabsContent } from '../components/ui/tabs';

const BASE_URL = import.meta.env.VITE_BACKEND_URL || 'https://stryda.ai';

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

// Demo data
const DEMO_INBOX: EmailMsg[] = [
  { id: '1', from: 'sarah@acme.com', to: 'me', subject: 'Partnership Opportunity', body: 'Hi, I would like to discuss a potential partnership...', is_read: false, is_starred: true, sent_at: '2025-01-15T10:30:00Z' },
  { id: '2', from: 'john@startup.io', to: 'me', subject: 'API Integration Question', body: 'We are looking to integrate your API into our workflow...', is_read: true, is_starred: false, sent_at: '2025-01-15T09:15:00Z' },
  { id: '3', from: 'team@github.com', to: 'me', subject: 'New PR needs review', body: 'A new pull request has been opened on your repository...', is_read: true, is_starred: false, sent_at: '2025-01-14T16:00:00Z' },
];

const DEMO_TEMPLATES: EmailTemplate[] = [
  { id: 't1', name: 'Welcome Email', subject: 'Welcome to {{company_name}}!', body: 'Hi {{first_name}},\n\nWelcome to {{company_name}}! We are excited to have you on board.\n\nBest regards,\n{{sender_name}}', variables: ['first_name', 'company_name', 'sender_name'], created_at: '2025-01-10T00:00:00Z' },
  { id: 't2', name: 'Follow-up', subject: 'Following up on our conversation', body: 'Hi {{first_name}},\n\nI wanted to follow up on our recent conversation about {{topic}}.\n\nLet me know if you have any questions.\n\nBest,\n{{sender_name}}', variables: ['first_name', 'topic', 'sender_name'], created_at: '2025-01-08T00:00:00Z' },
];

const DEMO_CAMPAIGNS: Campaign[] = [
  { id: 'c1', name: 'Q1 Newsletter', template_id: 't1', status: 'sent', audience_count: 500, sent_count: 487, open_rate: 34.2, scheduled_at: null, created_at: '2025-01-05T00:00:00Z' },
  { id: 'c2', name: 'Product Launch', template_id: 't2', status: 'scheduled', audience_count: 1200, sent_count: 0, open_rate: 0, scheduled_at: '2025-02-01T09:00:00Z', created_at: '2025-01-14T00:00:00Z' },
];

export default function EmailPage() {
  const [inbox, setInbox] = useState<EmailMsg[]>(DEMO_INBOX);
  const [templates, setTemplates] = useState<EmailTemplate[]>(DEMO_TEMPLATES);
  const [campaigns, setCampaigns] = useState<Campaign[]>(DEMO_CAMPAIGNS);
  const [selectedEmail, setSelectedEmail] = useState<EmailMsg | null>(null);
  const [showCompose, setShowCompose] = useState(false);
  const [composeData, setComposeData] = useState({ to: '', subject: '', body: '' });
  const [searchQuery, setSearchQuery] = useState('');
  const [showNewTemplate, setShowNewTemplate] = useState(false);
  const [newTemplate, setNewTemplate] = useState({ name: '', subject: '', body: '' });
  const [showCampaignWizard, setShowCampaignWizard] = useState(false);
  const [campaignStep, setCampaignStep] = useState(0);
  const [newCampaign, setNewCampaign] = useState({ name: '', template_id: '', audience_filter: '', schedule: '' });

  const filteredInbox = inbox.filter(e =>
    e.subject.toLowerCase().includes(searchQuery.toLowerCase()) ||
    e.from.toLowerCase().includes(searchQuery.toLowerCase())
  );

  const handleSendEmail = () => {
    if (!composeData.to || !composeData.subject) return;
    // Simulate sending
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
    <div className="p-6 max-w-[1400px] mx-auto space-y-6">
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-bold text-foreground flex items-center gap-2"><Mail size={24} /> Email Center</h1>
        <Button size="sm" onClick={() => setShowCompose(true)}><Plus size={14} className="mr-1" /> Compose</Button>
      </div>

      {/* Compose Modal */}
      {showCompose && (
        <Card className="p-4 space-y-3 border-primary/50">
          <div className="flex items-center justify-between">
            <span className="text-sm font-medium">New Email</span>
            <button onClick={() => setShowCompose(false)} className="text-muted-foreground hover:text-foreground">&times;</button>
          </div>
          <Input placeholder="To" value={composeData.to} onChange={e => setComposeData(p => ({ ...p, to: e.target.value }))} className="h-9" />
          <Input placeholder="Subject" value={composeData.subject} onChange={e => setComposeData(p => ({ ...p, subject: e.target.value }))} className="h-9" />
          <textarea value={composeData.body} onChange={e => setComposeData(p => ({ ...p, body: e.target.value }))}
            className="w-full h-40 bg-transparent border rounded-lg p-3 text-sm resize-none focus:outline-none focus:ring-1 focus:ring-primary"
            placeholder="Write your message..." />
          <div className="flex gap-2">
            <Button size="sm" onClick={handleSendEmail}><Send size={14} className="mr-1" /> Send</Button>
            <Button size="sm" variant="ghost" onClick={() => setShowCompose(false)}>Discard</Button>
          </div>
        </Card>
      )}

      <Tabs defaultValue="inbox">
        <TabsList>
          <TabsTrigger value="inbox">Inbox</TabsTrigger>
          <TabsTrigger value="sent">Sent</TabsTrigger>
          <TabsTrigger value="templates">Templates</TabsTrigger>
          <TabsTrigger value="campaigns">Campaigns</TabsTrigger>
        </TabsList>

        {/* Inbox */}
        <TabsContent value="inbox" className="space-y-4">
          <div className="relative max-w-sm">
            <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
            <Input placeholder="Search emails..." value={searchQuery} onChange={e => setSearchQuery(e.target.value)} className="pl-9 h-9" />
          </div>

          <div className="flex gap-4">
            <div className="flex-1 border rounded-lg divide-y">
              {filteredInbox.length === 0 && (
                <div className="p-8 text-center text-muted-foreground text-sm">No emails found</div>
              )}
              {filteredInbox.map(email => (
                <button key={email.id} onClick={() => setSelectedEmail(email)}
                  className={`w-full text-left p-3 hover:bg-muted/30 transition-colors flex items-center gap-3 ${selectedEmail?.id === email.id ? 'bg-muted/50' : ''} ${!email.is_read ? 'font-medium' : ''}`}>
                  <button onClick={e => { e.stopPropagation(); setInbox(prev => prev.map(m => m.id === email.id ? { ...m, is_starred: !m.is_starred } : m)); }}
                    className={email.is_starred ? 'text-amber-400' : 'text-muted-foreground/30 hover:text-muted-foreground'}>
                    <Star size={14} fill={email.is_starred ? 'currentColor' : 'none'} />
                  </button>
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center justify-between">
                      <span className="text-sm truncate">{email.from}</span>
                      <span className="text-xs text-muted-foreground shrink-0">{new Date(email.sent_at).toLocaleDateString()}</span>
                    </div>
                    <p className="text-sm truncate">{email.subject}</p>
                    <p className="text-xs text-muted-foreground truncate">{email.body.slice(0, 80)}</p>
                  </div>
                </button>
              ))}
            </div>

            {selectedEmail && (
              <Card className="w-[400px] p-4 space-y-3 shrink-0">
                <div className="flex items-center justify-between">
                  <h3 className="font-semibold text-sm">{selectedEmail.subject}</h3>
                  <button onClick={() => setSelectedEmail(null)} className="text-muted-foreground hover:text-foreground">&times;</button>
                </div>
                <div className="text-xs text-muted-foreground">
                  From: {selectedEmail.from}<br />
                  Date: {new Date(selectedEmail.sent_at).toLocaleString()}
                </div>
                <div className="text-sm whitespace-pre-wrap border-t pt-3">{selectedEmail.body}</div>
              </Card>
            )}
          </div>
        </TabsContent>

        {/* Sent */}
        <TabsContent value="sent">
          <div className="text-center p-12 text-muted-foreground text-sm">No sent emails yet. Compose and send your first email.</div>
        </TabsContent>

        {/* Templates */}
        <TabsContent value="templates" className="space-y-4">
          <Button size="sm" onClick={() => setShowNewTemplate(!showNewTemplate)}><Plus size={14} className="mr-1" /> New Template</Button>

          {showNewTemplate && (
            <Card className="p-4 space-y-3 border-dashed">
              <Input placeholder="Template name" value={newTemplate.name} onChange={e => setNewTemplate(p => ({ ...p, name: e.target.value }))} className="h-9" />
              <Input placeholder="Subject (use {{variable}} for placeholders)" value={newTemplate.subject} onChange={e => setNewTemplate(p => ({ ...p, subject: e.target.value }))} className="h-9" />
              <textarea value={newTemplate.body} onChange={e => setNewTemplate(p => ({ ...p, body: e.target.value }))}
                className="w-full h-32 bg-transparent border rounded-lg p-3 text-sm font-mono resize-none focus:outline-none focus:ring-1 focus:ring-primary"
                placeholder="Email body (use {{variable}} for placeholders)..." />
              <div className="flex gap-2">
                <Button size="sm" onClick={handleSaveTemplate}>Save Template</Button>
                <Button size="sm" variant="ghost" onClick={() => setShowNewTemplate(false)}>Cancel</Button>
              </div>
            </Card>
          )}

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {templates.map(t => (
              <Card key={t.id} className="p-4 space-y-2">
                <div className="flex items-center justify-between">
                  <h3 className="font-semibold text-sm">{t.name}</h3>
                  <FileText size={14} className="text-muted-foreground" />
                </div>
                <p className="text-xs text-muted-foreground">Subject: {t.subject}</p>
                <div className="flex gap-1 flex-wrap">
                  {t.variables.map(v => <Badge key={v} variant="outline" className="text-xs">{`{{${v}}}`}</Badge>)}
                </div>
                <p className="text-xs text-muted-foreground line-clamp-2">{t.body}</p>
              </Card>
            ))}
          </div>
        </TabsContent>

        {/* Campaigns */}
        <TabsContent value="campaigns" className="space-y-4">
          <Button size="sm" onClick={() => { setShowCampaignWizard(true); setCampaignStep(0); }}>
            <Plus size={14} className="mr-1" /> New Campaign
          </Button>

          {showCampaignWizard && (
            <Card className="p-4 space-y-4 border-dashed">
              <div className="flex items-center gap-2 mb-2">
                {['Name', 'Template', 'Audience', 'Schedule'].map((step, i) => (
                  <div key={step} className="flex items-center gap-1">
                    <div className={`w-6 h-6 rounded-full flex items-center justify-center text-xs ${campaignStep >= i ? 'bg-primary text-primary-foreground' : 'bg-muted text-muted-foreground'}`}>{i + 1}</div>
                    <span className="text-xs">{step}</span>
                    {i < 3 && <ChevronRight size={12} className="text-muted-foreground" />}
                  </div>
                ))}
              </div>

              {campaignStep === 0 && (
                <Input placeholder="Campaign name" value={newCampaign.name} onChange={e => setNewCampaign(p => ({ ...p, name: e.target.value }))} className="h-9" />
              )}
              {campaignStep === 1 && (
                <select value={newCampaign.template_id} onChange={e => setNewCampaign(p => ({ ...p, template_id: e.target.value }))}
                  className="w-full h-9 rounded border bg-background px-3 text-sm">
                  <option value="">Select template...</option>
                  {templates.map(t => <option key={t.id} value={t.id}>{t.name}</option>)}
                </select>
              )}
              {campaignStep === 2 && (
                <Input placeholder="Audience filter (e.g. tag:customer)" value={newCampaign.audience_filter} onChange={e => setNewCampaign(p => ({ ...p, audience_filter: e.target.value }))} className="h-9" />
              )}
              {campaignStep === 3 && (
                <Input type="datetime-local" value={newCampaign.schedule} onChange={e => setNewCampaign(p => ({ ...p, schedule: e.target.value }))} className="h-9" />
              )}

              <div className="flex gap-2">
                {campaignStep > 0 && <Button size="sm" variant="outline" onClick={() => setCampaignStep(s => s - 1)}>Back</Button>}
                {campaignStep < 3 ? (
                  <Button size="sm" onClick={() => setCampaignStep(s => s + 1)}>Next</Button>
                ) : (
                  <Button size="sm" onClick={() => {
                    setCampaigns(prev => [...prev, {
                      id: `c${Date.now()}`, name: newCampaign.name, template_id: newCampaign.template_id,
                      status: 'scheduled', audience_count: 0, sent_count: 0, open_rate: 0,
                      scheduled_at: newCampaign.schedule || null, created_at: new Date().toISOString(),
                    }]);
                    setShowCampaignWizard(false);
                    setNewCampaign({ name: '', template_id: '', audience_filter: '', schedule: '' });
                  }}>Create Campaign</Button>
                )}
                <Button size="sm" variant="ghost" onClick={() => setShowCampaignWizard(false)}>Cancel</Button>
              </div>
            </Card>
          )}

          <div className="border rounded-lg overflow-hidden">
            <table className="w-full text-sm">
              <thead className="bg-muted/50">
                <tr>
                  <th className="text-left p-3 font-medium">Name</th>
                  <th className="text-left p-3 font-medium">Status</th>
                  <th className="text-left p-3 font-medium">Audience</th>
                  <th className="text-left p-3 font-medium">Sent</th>
                  <th className="text-left p-3 font-medium">Open Rate</th>
                  <th className="text-left p-3 font-medium">Scheduled</th>
                </tr>
              </thead>
              <tbody>
                {campaigns.map(c => (
                  <tr key={c.id} className="border-t">
                    <td className="p-3 font-medium">{c.name}</td>
                    <td className="p-3"><Badge variant={c.status === 'sent' ? 'default' : 'outline'} className="text-xs">{c.status}</Badge></td>
                    <td className="p-3 text-muted-foreground">{c.audience_count}</td>
                    <td className="p-3 text-muted-foreground">{c.sent_count}</td>
                    <td className="p-3 text-muted-foreground">{c.open_rate}%</td>
                    <td className="p-3 text-muted-foreground">{c.scheduled_at ? new Date(c.scheduled_at).toLocaleString() : '-'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </TabsContent>
      </Tabs>
    </div>
  );
}
