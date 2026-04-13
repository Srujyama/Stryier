import { useState } from 'react';
import { Store, Search, Star, Download, ChevronRight, ArrowLeft, Filter, Package, Plus, Sparkles, TrendingUp, Check, ArrowUpDown } from 'lucide-react';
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
  { id: '1', name: 'Slack Notifications', description: 'Send workflow notifications to Slack channels with rich formatting and thread support.', category: 'Communication', icon: '\u{1F4AC}', price: 0, rating: 4.8, install_count: 12500, author: 'Stryda Team', is_featured: true, tags: ['slack', 'notifications'] },
  { id: '2', name: 'Salesforce Sync', description: 'Bi-directional sync between Stryda CRM and Salesforce. Automatically keep contacts, deals, and activities in sync.', category: 'CRM', icon: '\u{2601}\u{FE0F}', price: 29, rating: 4.6, install_count: 3400, author: 'CloudBridge', is_featured: true, tags: ['salesforce', 'crm', 'sync'] },
  { id: '3', name: 'GitHub Actions Trigger', description: 'Trigger workflows from GitHub events and create issues from workflow results.', category: 'DevOps', icon: '\u{1F419}', price: 0, rating: 4.9, install_count: 8200, author: 'Stryda Team', is_featured: true, tags: ['github', 'ci/cd'] },
  { id: '4', name: 'GPT-4 Turbo Node', description: 'Add OpenAI GPT-4 Turbo as a step in your workflows with streaming support.', category: 'AI/ML', icon: '\u{1F916}', price: 0, rating: 4.7, install_count: 15000, author: 'Stryda Team', is_featured: false, tags: ['openai', 'gpt', 'ai'] },
  { id: '5', name: 'HubSpot Integration', description: 'Connect your HubSpot CRM with full contact and deal synchronization.', category: 'CRM', icon: '\u{1F7E0}', price: 19, rating: 4.4, install_count: 2100, author: 'HubSync', is_featured: false, tags: ['hubspot', 'crm'] },
  { id: '6', name: 'Analytics Dashboard Pack', description: 'Pre-built dashboard widgets for workflow analytics, cost tracking, and performance monitoring.', category: 'Analytics', icon: '\u{1F4CA}', price: 9, rating: 4.5, install_count: 4300, author: 'DataViz Pro', is_featured: false, tags: ['analytics', 'dashboard'] },
  { id: '7', name: 'Webhook Relay', description: 'Advanced webhook management with retry logic, transformation, and debugging tools.', category: 'Automation', icon: '\u{1F517}', price: 0, rating: 4.3, install_count: 6700, author: 'Stryda Team', is_featured: false, tags: ['webhook', 'automation'] },
  { id: '8', name: 'Email Campaign Engine', description: 'Build and send email campaigns directly from your workflows with A/B testing.', category: 'Marketing', icon: '\u{1F4E7}', price: 39, rating: 4.2, install_count: 1800, author: 'MailCraft', is_featured: true, tags: ['email', 'marketing'] },
  { id: '9', name: 'Jira Connector', description: 'Create, update, and track Jira issues from your automation workflows.', category: 'DevOps', icon: '\u{1F537}', price: 0, rating: 4.6, install_count: 5600, author: 'Stryda Team', is_featured: false, tags: ['jira', 'project-management'] },
  { id: '10', name: 'Stripe Billing Sync', description: 'Sync Stripe invoices, subscriptions, and payment events with your CRM.', category: 'Automation', icon: '\u{1F4B3}', price: 15, rating: 4.7, install_count: 3900, author: 'PaySync', is_featured: false, tags: ['stripe', 'billing'] },
];

function StarRating({ rating }: { rating: number }) {
  return (
    <div className="flex items-center gap-0.5">
      {[1, 2, 3, 4, 5].map(i => (
        <Star key={i} size={12} aria-hidden="true"
          className={i <= Math.round(rating) ? 'text-amber-400 fill-amber-400' : 'text-muted-foreground/20'}
        />
      ))}
      <span className="text-xs font-medium text-muted-foreground ml-1">{rating}</span>
    </div>
  );
}

type SortOption = 'popular' | 'top-rated' | 'price-low' | 'price-high' | 'name';

const SORT_OPTIONS: { key: SortOption; label: string }[] = [
  { key: 'popular', label: 'Most Popular' },
  { key: 'top-rated', label: 'Top Rated' },
  { key: 'price-low', label: 'Price: Low to High' },
  { key: 'price-high', label: 'Price: High to Low' },
  { key: 'name', label: 'Name A–Z' },
];

export default function MarketplacePage() {
  const [search, setSearch] = useState('');
  const [selectedCategory, setSelectedCategory] = useState('All');
  const [selectedListing, setSelectedListing] = useState<Listing | null>(null);
  const [installedIds, setInstalledIds] = useState<Set<string>>(new Set());
  const [sortBy, setSortBy] = useState<SortOption>('popular');
  const [showSortMenu, setShowSortMenu] = useState(false);

  const filtered = DEMO_LISTINGS.filter(l => {
    const matchesSearch = !search || l.name.toLowerCase().includes(search.toLowerCase()) || l.description.toLowerCase().includes(search.toLowerCase());
    const matchesCategory = selectedCategory === 'All' || l.category === selectedCategory;
    return matchesSearch && matchesCategory;
  }).sort((a, b) => {
    switch (sortBy) {
      case 'popular': return b.install_count - a.install_count;
      case 'top-rated': return b.rating - a.rating;
      case 'price-low': return a.price - b.price;
      case 'price-high': return b.price - a.price;
      case 'name': return a.name.localeCompare(b.name);
      default: return 0;
    }
  });

  const featured = DEMO_LISTINGS.filter(l => l.is_featured);

  const handleInstall = (listing: Listing) => {
    setInstalledIds(prev => new Set([...prev, listing.id]));
  };

  // Detail View
  if (selectedListing) {
    const l = selectedListing;
    const isInstalled = installedIds.has(l.id);
    return (
      <div className="p-6 max-w-[1400px] mx-auto space-y-6">
        <button onClick={() => setSelectedListing(null)} aria-label="Back to Marketplace" className="flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground transition-colors">
          <ArrowLeft size={14} aria-hidden="true" /> Back to Marketplace
        </button>

        <div className="flex gap-8">
          <div className="flex-1 space-y-5">
            <div className="flex items-center gap-4">
              <div className="w-16 h-16 rounded-2xl bg-muted/50 border flex items-center justify-center text-3xl shadow-sm">{l.icon}</div>
              <div>
                <h1 className="text-2xl font-bold tracking-tight text-foreground">{l.name}</h1>
                <p className="text-sm text-muted-foreground">by {l.author}</p>
              </div>
            </div>
            <div className="flex items-center gap-4">
              <StarRating rating={l.rating} />
              <span className="text-sm text-muted-foreground flex items-center gap-1">
                <Download size={12} aria-hidden="true" /> {l.install_count.toLocaleString()} installs
              </span>
              <Badge variant="outline" className="rounded-full text-xs">{l.category}</Badge>
            </div>
            <p className="text-sm text-muted-foreground leading-relaxed">{l.description}</p>
            <div className="flex gap-1.5 flex-wrap">
              {l.tags.map(t => <Badge key={t} variant="outline" className="text-xs rounded-full">{t}</Badge>)}
            </div>
          </div>

          <Card className="w-72 p-6 space-y-5 shrink-0 h-fit rounded-xl shadow-sm">
            <div className="text-center">
              <p className="text-3xl font-bold tracking-tight text-foreground">{l.price === 0 ? 'Free' : `$${l.price}`}<span className="text-sm font-normal text-muted-foreground">{l.price > 0 ? '/mo' : ''}</span></p>
            </div>
            <Button className="w-full rounded-lg" size="lg" onClick={() => handleInstall(l)} disabled={isInstalled} aria-label={isInstalled ? `${l.name} is installed` : `Install ${l.name}`}>
              {isInstalled ? <><Check size={16} className="mr-1.5" aria-hidden="true" /> Installed</> : 'Install'}
            </Button>
            <div className="space-y-2 text-xs text-muted-foreground">
              <div className="flex justify-between"><span>Category</span><span className="text-foreground">{l.category}</span></div>
              <div className="flex justify-between"><span>Author</span><span className="text-foreground">{l.author}</span></div>
              <div className="flex justify-between"><span>Rating</span><span className="text-foreground">{l.rating}/5</span></div>
            </div>
          </Card>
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
            <Store size={20} className="text-primary" aria-hidden="true" />
          </div>
          <div>
            <h1 className="text-2xl font-bold tracking-tight text-foreground">Marketplace</h1>
            <p className="text-sm text-muted-foreground">Discover integrations, plugins, and extensions</p>
          </div>
        </div>
      </div>

      <Tabs defaultValue="browse" className="space-y-6">
        <TabsList className="bg-muted/50 p-1 rounded-lg">
          <TabsTrigger value="browse" className="rounded-md text-sm data-[state=active]:shadow-sm">Browse</TabsTrigger>
          <TabsTrigger value="my-listings" className="rounded-md text-sm data-[state=active]:shadow-sm">My Listings</TabsTrigger>
        </TabsList>

        <TabsContent value="browse" className="space-y-6">
          {/* Search + Sort */}
          <div className="flex items-center gap-3">
            <div className="relative max-w-md flex-1">
              <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
              <Input placeholder="Search marketplace..." value={search} onChange={e => setSearch(e.target.value)} aria-label="Search marketplace" className="pl-9 h-10 rounded-lg" />
            </div>
            <div className="relative">
              <Button variant="outline" size="sm" className="h-10 gap-1.5 text-sm rounded-lg" onClick={() => setShowSortMenu(v => !v)} aria-label="Sort listings" aria-expanded={showSortMenu} aria-haspopup="listbox">
                <ArrowUpDown size={14} aria-hidden="true" />
                {SORT_OPTIONS.find(o => o.key === sortBy)?.label}
              </Button>
              {showSortMenu && (
                <>
                  <div className="fixed inset-0 z-40" onClick={() => setShowSortMenu(false)} />
                  <div role="listbox" aria-label="Sort options" className="absolute right-0 top-full mt-1 z-50 bg-popover border border-border rounded-lg shadow-lg py-1 min-w-[180px]">
                    {SORT_OPTIONS.map(opt => (
                      <button
                        key={opt.key}
                        role="option"
                        aria-selected={sortBy === opt.key}
                        onClick={() => { setSortBy(opt.key); setShowSortMenu(false); }}
                        className={`w-full text-left px-3 py-2 text-sm transition-colors hover:bg-accent ${sortBy === opt.key ? 'text-foreground font-medium' : 'text-muted-foreground'}`}
                      >
                        {opt.label}
                        {sortBy === opt.key && <Check size={12} className="inline ml-2" aria-hidden="true" />}
                      </button>
                    ))}
                  </div>
                </>
              )}
            </div>
          </div>

          {/* Category Pills */}
          <div className="flex gap-2 flex-wrap" role="tablist" aria-label="Category filter">
            {CATEGORIES.map(cat => (
              <button key={cat} role="tab" aria-selected={selectedCategory === cat} onClick={() => setSelectedCategory(cat)}
                className={`px-3.5 py-1.5 rounded-full text-sm transition-all duration-150
                  ${selectedCategory === cat
                    ? 'bg-primary text-primary-foreground font-medium shadow-sm'
                    : 'bg-muted/50 text-muted-foreground hover:bg-muted hover:text-foreground border border-transparent hover:border-border'
                  }`}>
                {cat}
              </button>
            ))}
          </div>

          {/* Featured */}
          {!search && selectedCategory === 'All' && (
            <div>
              <div className="flex items-center gap-2 mb-4">
                <Sparkles size={16} className="text-amber-500" aria-hidden="true" />
                <h2 className="text-lg font-semibold text-foreground">Featured</h2>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
                {featured.map(l => (
                  <Card key={l.id} className="rounded-xl hover:shadow-md hover:-translate-y-0.5 transition-all duration-200 cursor-pointer overflow-hidden group"
                    role="link" aria-label={`${l.name} by ${l.author} — ${l.price === 0 ? 'Free' : `$${l.price}/mo`}, ${l.rating} stars`}
                    onClick={() => setSelectedListing(l)}>
                    <div className="p-5 space-y-3">
                      <div className="flex items-center gap-3">
                        <div className="w-12 h-12 rounded-xl bg-muted/50 border flex items-center justify-center text-2xl group-hover:scale-105 transition-transform" aria-hidden="true">
                          {l.icon}
                        </div>
                        <div className="flex-1 min-w-0">
                          <h3 className="font-semibold text-sm text-foreground truncate">{l.name}</h3>
                          <p className="text-xs text-muted-foreground">{l.author}</p>
                        </div>
                      </div>
                      <p className="text-xs text-muted-foreground line-clamp-2 leading-relaxed">{l.description}</p>
                      <div className="flex items-center justify-between pt-1">
                        <StarRating rating={l.rating} />
                        <span className="text-xs font-semibold text-foreground">{l.price === 0 ? 'Free' : `$${l.price}/mo`}</span>
                      </div>
                    </div>
                  </Card>
                ))}
              </div>
            </div>
          )}

          {/* All Listings */}
          <div>
            {(search || selectedCategory !== 'All') && (
              <div className="flex items-center gap-2 mb-4">
                <h2 className="text-lg font-semibold text-foreground">
                  {selectedCategory !== 'All' ? selectedCategory : 'Search Results'}
                </h2>
                <Badge variant="outline" className="rounded-full text-xs">{filtered.length}</Badge>
              </div>
            )}
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {filtered.map(l => (
                <Card key={l.id} className="rounded-xl hover:shadow-md hover:-translate-y-0.5 transition-all duration-200 cursor-pointer overflow-hidden group"
                  role="link" aria-label={`${l.name} — ${l.category}, ${l.price === 0 ? 'Free' : `$${l.price}/mo`}`}
                  onClick={() => setSelectedListing(l)}>
                  <div className="p-5 space-y-3">
                    <div className="flex items-center gap-3">
                      <div className="w-11 h-11 rounded-xl bg-muted/50 border flex items-center justify-center text-xl group-hover:scale-105 transition-transform" aria-hidden="true">
                        {l.icon}
                      </div>
                      <div className="flex-1 min-w-0">
                        <h3 className="font-semibold text-sm truncate text-foreground">{l.name}</h3>
                        <p className="text-xs text-muted-foreground">{l.category}</p>
                      </div>
                      <span className="text-xs font-semibold shrink-0 text-foreground">{l.price === 0 ? 'Free' : `$${l.price}/mo`}</span>
                    </div>
                    <p className="text-xs text-muted-foreground line-clamp-2 leading-relaxed">{l.description}</p>
                    <div className="flex items-center justify-between pt-1">
                      <StarRating rating={l.rating} />
                      <span className="text-xs text-muted-foreground flex items-center gap-1">
                        <Download size={10} aria-hidden="true" /> {l.install_count.toLocaleString()}
                      </span>
                    </div>
                  </div>
                </Card>
              ))}
              {filtered.length === 0 && (
                <div className="col-span-3 flex flex-col items-center justify-center py-16 text-muted-foreground">
                  <div className="w-16 h-16 rounded-2xl bg-muted/50 flex items-center justify-center mb-4">
                    <Search size={28} className="opacity-30" aria-hidden="true" />
                  </div>
                  <p className="text-sm font-medium">No listings found</p>
                  <p className="text-xs mt-1">Try adjusting your search or category filter</p>
                </div>
              )}
            </div>
          </div>
        </TabsContent>

        <TabsContent value="my-listings">
          <div className="flex flex-col items-center justify-center py-16 text-muted-foreground">
            <div className="w-16 h-16 rounded-2xl bg-muted/50 flex items-center justify-center mb-4">
              <Package size={32} className="opacity-30" aria-hidden="true" />
            </div>
            <p className="text-sm font-medium">No published listings</p>
            <p className="text-xs mt-1">Create and publish your own integrations</p>
            <Button size="sm" className="mt-4 rounded-lg"><Plus size={14} className="mr-1.5" aria-hidden="true" /> Create Listing</Button>
          </div>
        </TabsContent>
      </Tabs>
    </div>
  );
}
