import { useState } from 'react';
import { Store, Search, Star, Download, ChevronRight, ArrowLeft, Filter, Package, Plus } from 'lucide-react';
import { Button } from '../components/ui/button';
import { Card } from '../components/ui/card';
import { Badge } from '../components/ui/badge';
import { Input } from '../components/ui/input';
import { Tabs, TabsList, TabsTrigger, TabsContent } from '../components/ui/tabs';

interface Listing {
  id: string; name: string; description: string; category: string;
  icon: string; price: number; rating: number; install_count: number;
  author: string; is_featured: boolean; tags: string[];
}

const CATEGORIES = ['All', 'Automation', 'CRM', 'Analytics', 'Communication', 'DevOps', 'AI/ML', 'Marketing'];

const DEMO_LISTINGS: Listing[] = [
  { id: '1', name: 'Slack Notifications', description: 'Send workflow notifications to Slack channels with rich formatting and thread support.', category: 'Communication', icon: '💬', price: 0, rating: 4.8, install_count: 12500, author: 'Stryda Team', is_featured: true, tags: ['slack', 'notifications'] },
  { id: '2', name: 'Salesforce Sync', description: 'Bi-directional sync between Stryda CRM and Salesforce. Automatically keep contacts, deals, and activities in sync.', category: 'CRM', icon: '☁️', price: 29, rating: 4.6, install_count: 3400, author: 'CloudBridge', is_featured: true, tags: ['salesforce', 'crm', 'sync'] },
  { id: '3', name: 'GitHub Actions Trigger', description: 'Trigger workflows from GitHub events and create issues from workflow results.', category: 'DevOps', icon: '🐙', price: 0, rating: 4.9, install_count: 8200, author: 'Stryda Team', is_featured: true, tags: ['github', 'ci/cd'] },
  { id: '4', name: 'GPT-4 Turbo Node', description: 'Add OpenAI GPT-4 Turbo as a step in your workflows with streaming support.', category: 'AI/ML', icon: '🤖', price: 0, rating: 4.7, install_count: 15000, author: 'Stryda Team', is_featured: false, tags: ['openai', 'gpt', 'ai'] },
  { id: '5', name: 'HubSpot Integration', description: 'Connect your HubSpot CRM with full contact and deal synchronization.', category: 'CRM', icon: '🟠', price: 19, rating: 4.4, install_count: 2100, author: 'HubSync', is_featured: false, tags: ['hubspot', 'crm'] },
  { id: '6', name: 'Analytics Dashboard Pack', description: 'Pre-built dashboard widgets for workflow analytics, cost tracking, and performance monitoring.', category: 'Analytics', icon: '📊', price: 9, rating: 4.5, install_count: 4300, author: 'DataViz Pro', is_featured: false, tags: ['analytics', 'dashboard'] },
  { id: '7', name: 'Webhook Relay', description: 'Advanced webhook management with retry logic, transformation, and debugging tools.', category: 'Automation', icon: '🔗', price: 0, rating: 4.3, install_count: 6700, author: 'Stryda Team', is_featured: false, tags: ['webhook', 'automation'] },
  { id: '8', name: 'Email Campaign Engine', description: 'Build and send email campaigns directly from your workflows with A/B testing.', category: 'Marketing', icon: '📧', price: 39, rating: 4.2, install_count: 1800, author: 'MailCraft', is_featured: true, tags: ['email', 'marketing'] },
  { id: '9', name: 'Jira Connector', description: 'Create, update, and track Jira issues from your automation workflows.', category: 'DevOps', icon: '🔷', price: 0, rating: 4.6, install_count: 5600, author: 'Stryda Team', is_featured: false, tags: ['jira', 'project-management'] },
  { id: '10', name: 'Stripe Billing Sync', description: 'Sync Stripe invoices, subscriptions, and payment events with your CRM.', category: 'Automation', icon: '💳', price: 15, rating: 4.7, install_count: 3900, author: 'PaySync', is_featured: false, tags: ['stripe', 'billing'] },
];

function StarRating({ rating }: { rating: number }) {
  return (
    <div className="flex items-center gap-0.5">
      {[1, 2, 3, 4, 5].map(i => (
        <Star key={i} size={12} className={i <= Math.round(rating) ? 'text-amber-400 fill-amber-400' : 'text-muted-foreground/30'} />
      ))}
      <span className="text-xs text-muted-foreground ml-1">{rating}</span>
    </div>
  );
}

export default function MarketplacePage() {
  const [search, setSearch] = useState('');
  const [selectedCategory, setSelectedCategory] = useState('All');
  const [selectedListing, setSelectedListing] = useState<Listing | null>(null);
  const [installedIds, setInstalledIds] = useState<Set<string>>(new Set());

  const filtered = DEMO_LISTINGS.filter(l => {
    const matchesSearch = !search || l.name.toLowerCase().includes(search.toLowerCase()) || l.description.toLowerCase().includes(search.toLowerCase());
    const matchesCategory = selectedCategory === 'All' || l.category === selectedCategory;
    return matchesSearch && matchesCategory;
  });

  const featured = DEMO_LISTINGS.filter(l => l.is_featured);

  const handleInstall = (listing: Listing) => {
    setInstalledIds(prev => new Set([...prev, listing.id]));
  };

  if (selectedListing) {
    const l = selectedListing;
    const isInstalled = installedIds.has(l.id);
    return (
      <div className="p-6 max-w-[1400px] mx-auto space-y-6">
        <button onClick={() => setSelectedListing(null)} className="flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
          <ArrowLeft size={14} /> Back to Marketplace
        </button>

        <div className="flex gap-8">
          <div className="flex-1 space-y-4">
            <div className="flex items-center gap-4">
              <div className="w-16 h-16 rounded-xl bg-muted flex items-center justify-center text-3xl">{l.icon}</div>
              <div>
                <h1 className="text-2xl font-bold">{l.name}</h1>
                <p className="text-sm text-muted-foreground">by {l.author}</p>
              </div>
            </div>
            <div className="flex items-center gap-4">
              <StarRating rating={l.rating} />
              <span className="text-sm text-muted-foreground">{l.install_count.toLocaleString()} installs</span>
              <Badge variant="outline">{l.category}</Badge>
            </div>
            <p className="text-sm text-muted-foreground leading-relaxed">{l.description}</p>
            <div className="flex gap-1">{l.tags.map(t => <Badge key={t} variant="outline" className="text-xs">{t}</Badge>)}</div>
          </div>

          <Card className="w-64 p-4 space-y-4 shrink-0 h-fit">
            <div className="text-center">
              <p className="text-2xl font-bold">{l.price === 0 ? 'Free' : `$${l.price}/mo`}</p>
            </div>
            <Button className="w-full" onClick={() => handleInstall(l)} disabled={isInstalled}>
              {isInstalled ? 'Installed' : 'Install'}
            </Button>
          </Card>
        </div>
      </div>
    );
  }

  return (
    <div className="p-6 max-w-[1400px] mx-auto space-y-6">
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-bold text-foreground flex items-center gap-2"><Store size={24} /> Marketplace</h1>
      </div>

      <Tabs defaultValue="browse">
        <TabsList>
          <TabsTrigger value="browse">Browse</TabsTrigger>
          <TabsTrigger value="my-listings">My Listings</TabsTrigger>
        </TabsList>

        <TabsContent value="browse" className="space-y-6">
          {/* Search */}
          <div className="relative max-w-md">
            <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
            <Input placeholder="Search marketplace..." value={search} onChange={e => setSearch(e.target.value)} className="pl-9 h-9" />
          </div>

          {/* Featured */}
          {!search && selectedCategory === 'All' && (
            <div>
              <h2 className="text-lg font-semibold mb-3">Featured</h2>
              <div className="flex gap-4 overflow-x-auto pb-2">
                {featured.map(l => (
                  <Card key={l.id} className="min-w-[280px] p-4 space-y-2 cursor-pointer hover:border-primary/50 transition-colors" onClick={() => setSelectedListing(l)}>
                    <div className="flex items-center gap-3">
                      <div className="w-10 h-10 rounded-lg bg-muted flex items-center justify-center text-xl">{l.icon}</div>
                      <div>
                        <h3 className="font-semibold text-sm">{l.name}</h3>
                        <p className="text-xs text-muted-foreground">{l.author}</p>
                      </div>
                    </div>
                    <p className="text-xs text-muted-foreground line-clamp-2">{l.description}</p>
                    <div className="flex items-center justify-between">
                      <StarRating rating={l.rating} />
                      <span className="text-xs font-medium">{l.price === 0 ? 'Free' : `$${l.price}/mo`}</span>
                    </div>
                  </Card>
                ))}
              </div>
            </div>
          )}

          <div className="flex gap-6">
            {/* Category sidebar */}
            <div className="w-48 shrink-0 space-y-1">
              <p className="text-xs font-medium text-muted-foreground mb-2 flex items-center gap-1"><Filter size={12} /> Categories</p>
              {CATEGORIES.map(cat => (
                <button key={cat} onClick={() => setSelectedCategory(cat)}
                  className={`w-full text-left px-3 py-1.5 rounded text-sm transition-colors ${selectedCategory === cat ? 'bg-muted text-foreground font-medium' : 'text-muted-foreground hover:text-foreground hover:bg-muted/50'}`}>
                  {cat}
                </button>
              ))}
            </div>

            {/* Listings grid */}
            <div className="flex-1 grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {filtered.map(l => (
                <Card key={l.id} className="p-4 space-y-2 cursor-pointer hover:border-primary/50 transition-colors" onClick={() => setSelectedListing(l)}>
                  <div className="flex items-center gap-3">
                    <div className="w-10 h-10 rounded-lg bg-muted flex items-center justify-center text-xl">{l.icon}</div>
                    <div className="flex-1 min-w-0">
                      <h3 className="font-semibold text-sm truncate">{l.name}</h3>
                      <p className="text-xs text-muted-foreground">{l.category}</p>
                    </div>
                    <span className="text-xs font-medium shrink-0">{l.price === 0 ? 'Free' : `$${l.price}/mo`}</span>
                  </div>
                  <p className="text-xs text-muted-foreground line-clamp-2">{l.description}</p>
                  <div className="flex items-center justify-between">
                    <StarRating rating={l.rating} />
                    <span className="text-xs text-muted-foreground flex items-center gap-1"><Download size={10} /> {l.install_count.toLocaleString()}</span>
                  </div>
                </Card>
              ))}
              {filtered.length === 0 && (
                <div className="col-span-3 text-center py-12 text-muted-foreground text-sm">No listings found.</div>
              )}
            </div>
          </div>
        </TabsContent>

        <TabsContent value="my-listings">
          <div className="text-center py-16 text-muted-foreground">
            <Package size={48} className="mx-auto mb-4 opacity-30" />
            <p className="text-sm">You have not published any listings yet.</p>
            <Button size="sm" className="mt-4"><Plus size={14} className="mr-1" /> Create Listing</Button>
          </div>
        </TabsContent>
      </Tabs>
    </div>
  );
}
