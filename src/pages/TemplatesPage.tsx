import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { BookTemplate, GitBranch, Shield, Bot, Copy, Loader2, MessageSquare, Cpu, Table2, FileText, Search, Zap, ChevronLeft, ChevronRight, ChevronsLeft, ChevronsRight, ArrowUpDown, Download, AlertCircle, RefreshCw } from 'lucide-react';
import { useApi } from '../api/useApi';
import type { TemplateOut } from '../api/client';
import { Button } from '../components/ui/button';
import { Badge } from '../components/ui/badge';
import { Card, CardContent } from '../components/ui/card';
import { Input } from '../components/ui/input';
import { cn } from '../lib/utils';

// ── Product types ──
type ProductType = 'all' | 'workflow' | 'chatbot' | 'agent' | 'table' | 'form';

const PRODUCT_TABS: { key: ProductType; label: string; icon: typeof Zap }[] = [
  { key: 'all', label: 'All', icon: BookTemplate },
  { key: 'workflow', label: 'Workflows', icon: GitBranch },
  { key: 'chatbot', label: 'Chatbots', icon: MessageSquare },
  { key: 'agent', label: 'Agents', icon: Cpu },
  { key: 'table', label: 'Tables', icon: Table2 },
  { key: 'form', label: 'Forms', icon: FileText },
];

// ── Static templates for non-workflow products ──
interface StaticTemplate {
  id: string;
  product: ProductType;
  category: string;
  name: string;
  description: string;
}

const CHATBOT_TEMPLATES: StaticTemplate[] = [
  // Customer Support
  { id: 'cb-support-general', product: 'chatbot', category: 'customer-support', name: 'General Support Bot', description: 'Answer common questions about your product, pricing, and features using a knowledge base.' },
  { id: 'cb-support-technical', product: 'chatbot', category: 'customer-support', name: 'Technical Support Bot', description: 'Help users troubleshoot issues with step-by-step guidance and documentation links.' },
  { id: 'cb-support-onboarding', product: 'chatbot', category: 'customer-support', name: 'Onboarding Assistant', description: 'Guide new users through setup, account configuration, and first steps.' },
  { id: 'cb-support-faq', product: 'chatbot', category: 'customer-support', name: 'FAQ Bot', description: 'Instant answers to frequently asked questions. Reduces ticket volume by 40-60%.' },
  // Sales
  { id: 'cb-sales-lead', product: 'chatbot', category: 'sales', name: 'Lead Qualification Bot', description: 'Qualify inbound leads by asking budget, timeline, and needs before routing to sales.' },
  { id: 'cb-sales-product', product: 'chatbot', category: 'sales', name: 'Product Recommendation Bot', description: 'Recommend products based on customer preferences and browsing history.' },
  { id: 'cb-sales-booking', product: 'chatbot', category: 'sales', name: 'Demo Booking Bot', description: 'Let prospects book demos directly through chat. Integrates with calendar tools.' },
  // Internal
  { id: 'cb-internal-hr', product: 'chatbot', category: 'internal', name: 'HR Policy Bot', description: 'Answer employee questions about PTO, benefits, expenses, and company policies.' },
  { id: 'cb-internal-it', product: 'chatbot', category: 'internal', name: 'IT Helpdesk Bot', description: 'Handle common IT requests: password resets, VPN setup, software access.' },
  { id: 'cb-internal-wiki', product: 'chatbot', category: 'internal', name: 'Knowledge Base Search', description: 'Chat interface for your internal wiki. Finds answers across Notion, Confluence, or Google Docs.' },
  // E-commerce
  { id: 'cb-ecom-order', product: 'chatbot', category: 'e-commerce', name: 'Order Status Bot', description: 'Let customers check order status, tracking, and estimated delivery times.' },
  { id: 'cb-ecom-returns', product: 'chatbot', category: 'e-commerce', name: 'Returns & Refunds Bot', description: 'Guide customers through the return process and initiate refund requests.' },
];

const AGENT_TEMPLATES: StaticTemplate[] = [
  // Research
  { id: 'ag-research-market', product: 'agent', category: 'research', name: 'Market Research Agent', description: 'Research competitors, market trends, and industry reports. Outputs structured summaries.' },
  { id: 'ag-research-content', product: 'agent', category: 'research', name: 'Content Research Agent', description: 'Research topics, find sources, and compile outlines for blog posts and articles.' },
  { id: 'ag-research-academic', product: 'agent', category: 'research', name: 'Academic Research Agent', description: 'Search papers, summarize findings, and identify key citations for a research topic.' },
  { id: 'ag-research-competitor', product: 'agent', category: 'research', name: 'Competitor Intelligence Agent', description: 'Monitor competitor product launches, pricing changes, job postings, and press releases.' },
  { id: 'ag-research-patent', product: 'agent', category: 'research', name: 'Patent Research Agent', description: 'Search patent databases for prior art, analyze claims, and summarize relevant filings.' },
  // Data Processing
  { id: 'ag-data-extract', product: 'agent', category: 'data-processing', name: 'Data Extraction Agent', description: 'Extract structured data from unstructured sources (PDFs, emails, web pages).' },
  { id: 'ag-data-clean', product: 'agent', category: 'data-processing', name: 'Data Cleaning Agent', description: 'Identify and fix data quality issues: duplicates, missing fields, format inconsistencies.' },
  { id: 'ag-data-enrich', product: 'agent', category: 'data-processing', name: 'Data Enrichment Agent', description: 'Enrich records with additional data from APIs, web scraping, or AI inference.' },
  { id: 'ag-data-migrate', product: 'agent', category: 'data-processing', name: 'Data Migration Agent', description: 'Map fields between schemas, transform data formats, and validate after migration.' },
  { id: 'ag-data-reconcile', product: 'agent', category: 'data-processing', name: 'Data Reconciliation Agent', description: 'Compare records across two systems, identify discrepancies, and generate a diff report.' },
  // Automation
  { id: 'ag-auto-email', product: 'agent', category: 'automation', name: 'Email Triage Agent', description: 'Read incoming emails, classify priority, draft responses, and route to the right team.' },
  { id: 'ag-auto-social', product: 'agent', category: 'automation', name: 'Social Media Agent', description: 'Monitor mentions, draft responses, and schedule posts across platforms.' },
  { id: 'ag-auto-report', product: 'agent', category: 'automation', name: 'Report Generation Agent', description: 'Pull data from multiple sources, analyze trends, and generate weekly reports.' },
  { id: 'ag-auto-scheduler', product: 'agent', category: 'automation', name: 'Meeting Scheduler Agent', description: 'Find optimal meeting times across calendars, send invites, and handle rescheduling.' },
  { id: 'ag-auto-followup', product: 'agent', category: 'automation', name: 'Follow-up Agent', description: 'Track conversations and tasks, send follow-up reminders, and escalate overdue items.' },
  { id: 'ag-auto-invoice', product: 'agent', category: 'automation', name: 'Invoice Processing Agent', description: 'Read invoices, extract line items, match to POs, and route for approval.' },
  // Code & DevOps
  { id: 'ag-dev-review', product: 'agent', category: 'code-devops', name: 'Code Review Agent', description: 'Review pull requests for bugs, security issues, and style violations.' },
  { id: 'ag-dev-docs', product: 'agent', category: 'code-devops', name: 'Documentation Agent', description: 'Generate and update documentation from code comments, READMEs, and API specs.' },
  { id: 'ag-dev-incident', product: 'agent', category: 'code-devops', name: 'Incident Response Agent', description: 'Analyze alerts, check logs, identify root cause, and suggest fixes.' },
  { id: 'ag-dev-migration', product: 'agent', category: 'code-devops', name: 'Dependency Update Agent', description: 'Check for outdated dependencies, assess breaking changes, and create upgrade PRs.' },
  { id: 'ag-dev-test', product: 'agent', category: 'code-devops', name: 'Test Generation Agent', description: 'Analyze code and generate unit tests, edge cases, and integration test scaffolds.' },
  { id: 'ag-dev-deploy', product: 'agent', category: 'code-devops', name: 'Deploy Monitor Agent', description: 'Watch deployments, check health metrics post-deploy, and auto-rollback on error spikes.' },
  // Sales & CRM
  { id: 'ag-sales-lead', product: 'agent', category: 'sales', name: 'Lead Scoring Agent', description: 'Score inbound leads based on firmographics, behavior, and engagement signals.' },
  { id: 'ag-sales-outreach', product: 'agent', category: 'sales', name: 'Outreach Personalization Agent', description: 'Research prospects and craft personalized outreach emails based on their company and role.' },
  { id: 'ag-sales-proposal', product: 'agent', category: 'sales', name: 'Proposal Writer Agent', description: 'Draft sales proposals tailored to prospect needs, pulling from case studies and pricing.' },
  { id: 'ag-sales-crm', product: 'agent', category: 'sales', name: 'CRM Hygiene Agent', description: 'Audit CRM data, flag stale deals, update missing fields, and deduplicate contacts.' },
  // Customer Success
  { id: 'ag-cs-onboard', product: 'agent', category: 'customer-success', name: 'Onboarding Agent', description: 'Guide new customers through setup, check milestone completion, and send helpful resources.' },
  { id: 'ag-cs-health', product: 'agent', category: 'customer-success', name: 'Health Score Agent', description: 'Calculate customer health scores from usage, support tickets, NPS, and engagement data.' },
  { id: 'ag-cs-renewal', product: 'agent', category: 'customer-success', name: 'Renewal Prep Agent', description: 'Prepare renewal packages: usage summary, ROI metrics, expansion opportunities.' },
  // Legal & Compliance
  { id: 'ag-legal-contract', product: 'agent', category: 'legal', name: 'Contract Review Agent', description: 'Review contracts for risky clauses, non-standard terms, and missing protections.' },
  { id: 'ag-legal-privacy', product: 'agent', category: 'legal', name: 'Privacy Audit Agent', description: 'Scan codebase and data flows for GDPR/CCPA compliance issues and PII exposure.' },
  { id: 'ag-legal-compliance', product: 'agent', category: 'legal', name: 'Regulatory Monitor Agent', description: 'Track regulatory changes in your industry and assess impact on your business.' },
];

const TABLE_TEMPLATES: StaticTemplate[] = [
  // CRM
  { id: 'tb-crm-contacts', product: 'table', category: 'crm', name: 'Contacts', description: 'Track contacts with name, email, company, phone, status, and notes.' },
  { id: 'tb-crm-deals', product: 'table', category: 'crm', name: 'Deal Pipeline', description: 'Track deals through stages: Lead > Qualified > Proposal > Negotiation > Won/Lost.' },
  { id: 'tb-crm-companies', product: 'table', category: 'crm', name: 'Companies', description: 'Company directory with size, industry, revenue, and associated contacts.' },
  // Project Management
  { id: 'tb-pm-tasks', product: 'table', category: 'project-management', name: 'Task Tracker', description: 'Track tasks with assignee, priority, due date, status, and tags.' },
  { id: 'tb-pm-bugs', product: 'table', category: 'project-management', name: 'Bug Tracker', description: 'Log bugs with severity, steps to reproduce, assignee, and resolution status.' },
  { id: 'tb-pm-sprints', product: 'table', category: 'project-management', name: 'Sprint Board', description: 'Manage sprint items: story points, status (Backlog/In Progress/Done), and assignees.' },
  // Content
  { id: 'tb-content-calendar', product: 'table', category: 'content', name: 'Content Calendar', description: 'Plan content with publish date, author, status, channel, and topic.' },
  { id: 'tb-content-assets', product: 'table', category: 'content', name: 'Asset Library', description: 'Organize images, videos, and documents with tags, URLs, and usage notes.' },
  // Operations
  { id: 'tb-ops-inventory', product: 'table', category: 'operations', name: 'Inventory', description: 'Track products with SKU, quantity, location, reorder point, and supplier.' },
  { id: 'tb-ops-vendors', product: 'table', category: 'operations', name: 'Vendor Directory', description: 'Manage vendors with contact info, contract terms, and payment details.' },
];

const FORM_TEMPLATES: StaticTemplate[] = [
  // Feedback
  { id: 'fm-feedback-nps', product: 'form', category: 'feedback', name: 'NPS Survey', description: 'Net Promoter Score survey with rating and open-ended follow-up question.' },
  { id: 'fm-feedback-csat', product: 'form', category: 'feedback', name: 'Customer Satisfaction', description: 'Rate satisfaction with support interaction. Star rating + comments.' },
  { id: 'fm-feedback-product', product: 'form', category: 'feedback', name: 'Product Feedback', description: 'Collect feature requests, bug reports, and improvement suggestions.' },
  // Lead Generation
  { id: 'fm-lead-contact', product: 'form', category: 'lead-generation', name: 'Contact Form', description: 'Simple contact form with name, email, subject, and message.' },
  { id: 'fm-lead-demo', product: 'form', category: 'lead-generation', name: 'Demo Request', description: 'Capture demo requests with company size, use case, and preferred time.' },
  { id: 'fm-lead-waitlist', product: 'form', category: 'lead-generation', name: 'Waitlist Signup', description: 'Early access waitlist with email, role, and what they are looking forward to.' },
  // HR & Recruiting
  { id: 'fm-hr-application', product: 'form', category: 'hr', name: 'Job Application', description: 'Collect applications with resume upload, cover letter, and work history.' },
  { id: 'fm-hr-onboarding', product: 'form', category: 'hr', name: 'Employee Onboarding', description: 'New hire checklist: personal info, emergency contact, equipment preferences.' },
  { id: 'fm-hr-timeoff', product: 'form', category: 'hr', name: 'Time Off Request', description: 'PTO request form with date range, type, and manager approval.' },
  // Events
  { id: 'fm-event-rsvp', product: 'form', category: 'events', name: 'Event RSVP', description: 'Event registration with name, email, dietary preferences, and plus-one option.' },
  { id: 'fm-event-speaker', product: 'form', category: 'events', name: 'Speaker Submission', description: 'Call for speakers form with talk title, abstract, bio, and topic tags.' },
];

const ALL_STATIC_TEMPLATES = [...CHATBOT_TEMPLATES, ...AGENT_TEMPLATES, ...TABLE_TEMPLATES, ...FORM_TEMPLATES];

export default function TemplatesPage() {
  const [workflowTemplates, setWorkflowTemplates] = useState<TemplateOut[]>([]);
  const [workflowCategories, setWorkflowCategories] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [cloning, setCloning] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [productType, setProductType] = useState<ProductType>('all');
  const [selectedCat, setSelectedCat] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [sortBy, setSortBy] = useState<'name' | 'product'>('name');
  const navigate = useNavigate();
  const api = useApi();

  const fetchTemplates = () => {
    setLoading(true);
    setError(null);
    Promise.all([api.templates.list(), api.templates.categories()])
      .then(([tRaw, c]: [unknown, unknown]) => {
        const tr = tRaw as { templates?: unknown[] } | unknown[];
        const t = (Array.isArray(tr) ? tr : tr?.templates ?? []) as typeof workflowTemplates;
        setWorkflowTemplates(t);
        setWorkflowCategories(Array.isArray(c) ? c : []);
      })
      .catch((e) => setError((e as Error).message || 'Failed to load templates'))
      .finally(() => setLoading(false));
  };

  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { fetchTemplates(); }, []);

  // Build categories for the selected product type
  const getCategoriesForProduct = (): string[] => {
    if (productType === 'all') return [];
    if (productType === 'workflow') return workflowCategories;
    const templates = ALL_STATIC_TEMPLATES.filter(t => t.product === productType);
    return [...new Set(templates.map(t => t.category))];
  };

  const currentCategories = getCategoriesForProduct();

  // Filter templates
  type FilteredTemplate = {
    id: string;
    product: string;
    category: string;
    name: string;
    description: string;
    canvas_data?: unknown;
    is_template?: boolean;
    template_category?: string;
  };
  const getFilteredTemplates = (): FilteredTemplate[] => {
    const q = searchQuery.toLowerCase();
    const results: FilteredTemplate[] = [];

    // Workflow templates (from backend)
    if (productType === 'all' || productType === 'workflow') {
      const wfFiltered = workflowTemplates
        .filter(t => !selectedCat || t.template_category === selectedCat)
        .filter(t => !q || t.name.toLowerCase().includes(q) || (t.description || '').toLowerCase().includes(q))
        .map(t => ({ ...t, product: 'workflow', category: t.template_category ?? '' }));
      results.push(...wfFiltered);
    }

    // Static templates
    if (productType === 'all' || productType !== 'workflow') {
      const staticFiltered = ALL_STATIC_TEMPLATES
        .filter(t => productType === 'all' || t.product === productType)
        .filter(t => !selectedCat || t.category === selectedCat)
        .filter(t => !q || (t.name || '').toLowerCase().includes(q) || (t.description || '').toLowerCase().includes(q));
      results.push(...staticFiltered);
    }

    results.sort((a, b) => {
      switch (sortBy) {
        case 'product': return a.product.localeCompare(b.product) || a.name.localeCompare(b.name);
        default: return a.name.localeCompare(b.name);
      }
    });

    return results;
  };

  const filtered = getFilteredTemplates();

  // ── Pagination ──
  const PAGE_SIZE = 12;
  const [page, setPage] = useState(1);
  // Reset page when filters change
  useEffect(() => { setPage(1); }, [productType, selectedCat, searchQuery, sortBy]);
  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const paginatedTemplates = filtered.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE);
  const startItem = (safePage - 1) * PAGE_SIZE + 1;
  const endItem = Math.min(safePage * PAGE_SIZE, filtered.length);

  const handleCloneWorkflow = async (id: string) => {
    setCloning(id);
    try {
      const wf = await api.templates.clone(id);
      navigate(`/workflows/${wf.id}`);
    } catch (e) {
      setError((e as Error).message || 'Failed to clone template');
      setTimeout(() => setError(null), 4000);
    } finally { setCloning(null); }
  };

  const handleUseStatic = (template: StaticTemplate) => {
    // Navigate to the create page for the product with the template name pre-filled
    const routes: Record<string, string> = {
      chatbot: '/chatbots',
      agent: '/agents',
      table: '/tables',
      form: '/forms',
    };
    navigate(routes[template.product] || '/templates', { state: { templateName: template.name, templateDescription: template.description } });
  };

  const handleExportTemplates = () => {
    if (filtered.length === 0) return;
    const headers = ['Name', 'Product', 'Category', 'Description'];
    const esc = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const rows = filtered.map(t => [
      esc(t.name),
      esc((t as Record<string, unknown>).product || 'workflow'),
      esc((t as Record<string, unknown>).category || (t as Record<string, unknown>).template_category || ''),
      esc(t.description),
    ].join(','));
    const csv = [headers.join(','), ...rows].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `templates-export-${new Date().toISOString().slice(0, 10)}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  };

  const getProductIcon = (product: string) => {
    const icons: Record<string, typeof Zap> = { workflow: GitBranch, chatbot: MessageSquare, agent: Cpu, table: Table2, form: FileText };
    return icons[product] || BookTemplate;
  };

  const getProductColor = (product: string) => {
    const colors: Record<string, string> = {
      workflow: 'bg-violet-500/10 text-violet-400 border-violet-500/20',
      chatbot: 'bg-blue-500/10 text-blue-400 border-blue-500/20',
      agent: 'bg-amber-500/10 text-amber-400 border-amber-500/20',
      table: 'bg-emerald-500/10 text-emerald-400 border-emerald-500/20',
      form: 'bg-rose-500/10 text-rose-400 border-rose-500/20',
    };
    return colors[product] || 'bg-muted text-muted-foreground';
  };

  // Count per product
  const counts: Record<string, number> = {
    all: workflowTemplates.length + ALL_STATIC_TEMPLATES.length,
    workflow: workflowTemplates.length,
    chatbot: CHATBOT_TEMPLATES.length,
    agent: AGENT_TEMPLATES.length,
    table: TABLE_TEMPLATES.length,
    form: FORM_TEMPLATES.length,
  };

  return (
    <div className="p-4 sm:p-8 lg:p-12 max-w-6xl mx-auto animate-fade-in">
      <div className="flex items-start justify-between mb-8">
        <div>
          <h1 className="text-3xl font-semibold tracking-tight">Templates</h1>
          <p className="text-muted-foreground mt-1">Pre-built templates for workflows, chatbots, agents, tables, and forms</p>
        </div>
        <div className="relative">
          <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
          <Input
            placeholder="Search templates..."
            value={searchQuery}
            onChange={e => setSearchQuery(e.target.value)}
            className="pl-9 w-64"
            aria-label="Search templates"
          />
        </div>
      </div>

      {/* Product type tabs */}
      <div className="flex gap-1 mb-6 border-b border-border" role="tablist" aria-label="Filter by product type">
        {PRODUCT_TABS.map(tab => {
          const Icon = tab.icon;
          return (
            <button
              key={tab.key}
              role="tab"
              aria-selected={productType === tab.key}
              onClick={() => { setProductType(tab.key); setSelectedCat(''); }}
              className={cn(
                'flex items-center gap-1.5 px-4 py-2.5 text-sm font-medium border-b-2 -mb-px transition-colors',
                productType === tab.key ? 'border-foreground text-foreground' : 'border-transparent text-muted-foreground hover:text-foreground',
              )}
            >
              <Icon size={14} aria-hidden="true" />
              {tab.label}
              <span className="text-xs text-muted-foreground ml-1">({counts[tab.key]})</span>
            </button>
          );
        })}
      </div>

      {/* Category filter (within selected product) */}
      {currentCategories.length > 0 && (
        <div className="flex flex-wrap gap-2 mb-6" role="tablist" aria-label="Filter by category">
          <button
            role="tab"
            aria-selected={!selectedCat}
            onClick={() => setSelectedCat('')}
            className={cn(
              'px-3 py-1.5 text-xs font-medium rounded-full transition-colors border',
              !selectedCat ? 'bg-foreground text-background border-foreground' : 'bg-transparent text-muted-foreground border-border hover:text-foreground hover:border-foreground/30',
            )}
          >
            All
          </button>
          {currentCategories.map(c => (
            <button
              key={c}
              role="tab"
              aria-selected={selectedCat === c}
              onClick={() => setSelectedCat(c)}
              className={cn(
                'px-3 py-1.5 text-xs font-medium rounded-full transition-colors border capitalize',
                selectedCat === c ? 'bg-foreground text-background border-foreground' : 'bg-transparent text-muted-foreground border-border hover:text-foreground hover:border-foreground/30',
              )}
            >
              {c.replaceAll('-', ' ')}
            </button>
          ))}
        </div>
      )}

      {/* Sort + Export toolbar */}
      {!loading && filtered.length > 0 && (
        <div className="flex items-center justify-between mb-6">
          <p className="text-xs text-muted-foreground">
            {filtered.length} {filtered.length === 1 ? 'template' : 'templates'}
            {searchQuery.trim() ? ` matching "${searchQuery}"` : ''}
          </p>
          <div className="flex items-center gap-2">
            <div className="relative">
              <select
                value={sortBy}
                onChange={e => setSortBy(e.target.value as typeof sortBy)}
                aria-label="Sort templates"
                className="h-8 pl-7 pr-3 rounded-lg border bg-background text-xs text-foreground appearance-none cursor-pointer hover:border-muted-foreground/50 transition-colors"
              >
                <option value="name">Name A–Z</option>
                <option value="product">Product type</option>
              </select>
              <ArrowUpDown size={12} className="absolute left-2 top-1/2 -translate-y-1/2 text-muted-foreground pointer-events-none" aria-hidden="true" />
            </div>
            <Button variant="outline" size="sm" onClick={handleExportTemplates} className="h-8 gap-1.5 text-xs" aria-label={`Export ${filtered.length} templates as CSV`}>
              <Download size={12} aria-hidden="true" /> Export ({filtered.length})
            </Button>
          </div>
        </div>
      )}

      {/* Error */}
      {error && !loading && (
        <div className="flex flex-col items-center justify-center py-16 text-center">
          <div className="w-14 h-14 rounded-2xl bg-destructive/10 flex items-center justify-center mb-4">
            <AlertCircle size={28} className="text-destructive" aria-hidden="true" />
          </div>
          <p className="text-sm font-medium text-foreground mb-1">Failed to load templates</p>
          <p className="text-xs text-muted-foreground mb-4 max-w-sm">{error}</p>
          <Button size="sm" variant="outline" onClick={fetchTemplates} className="rounded-lg">
            <RefreshCw size={14} className="mr-1.5" aria-hidden="true" /> Try again
          </Button>
        </div>
      )}

      {/* Templates grid */}
      {loading ? (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {Array.from({ length: 6 }).map((_, i) => (
            <Card key={i}>
              <CardContent className="p-5 space-y-3">
                <div className="flex items-center gap-2">
                  <div className="h-5 w-16 bg-muted animate-pulse rounded-full" />
                  <div className="h-5 w-20 bg-muted animate-pulse rounded-full" />
                </div>
                <div className="h-4 w-3/4 bg-muted animate-pulse rounded" />
                <div className="space-y-1.5">
                  <div className="h-3 w-full bg-muted animate-pulse rounded" />
                  <div className="h-3 w-2/3 bg-muted animate-pulse rounded" />
                </div>
                <div className="flex items-center gap-3">
                  <div className="h-3 w-16 bg-muted animate-pulse rounded" />
                  <div className="h-3 w-12 bg-muted animate-pulse rounded" />
                </div>
                <div className="h-8 w-full bg-muted animate-pulse rounded-lg" />
              </CardContent>
            </Card>
          ))}
        </div>
      ) : filtered.length === 0 ? (
        <div className="text-center py-20 max-w-sm mx-auto">
          <div className="w-14 h-14 bg-muted/50 rounded-2xl flex items-center justify-center mx-auto mb-4">
            <BookTemplate size={24} className="text-muted-foreground/40" aria-hidden="true" />
          </div>
          <p className="text-sm font-medium text-muted-foreground mb-1">{searchQuery ? 'No templates match your search' : 'No templates in this category'}</p>
          <p className="text-xs text-muted-foreground/60">
            {searchQuery
              ? 'Try a broader search term or browse a different category.'
              : 'Browse "All" to see every available template, or try a different category.'}
          </p>
        </div>
      ) : (
        <>
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {paginatedTemplates.map((t, i) => {
            const tr = t as Record<string, unknown> & { canvas_data?: { nodes?: Array<{ data?: { type?: string; requiresApproval?: boolean } }> } };
            const isWorkflow = tr.product === 'workflow' || Boolean(tr.is_template);
            const product = (tr.product as string) || 'workflow';
            const ProductIcon = getProductIcon(product);
            const nodes = isWorkflow ? (tr.canvas_data?.nodes ?? []) : [];
            const nodeCount = nodes.length;
            const aiCount = nodes.filter((n) => n.data && ['ai_action', 'ai_decision', 'ai_transform'].includes(n.data.type ?? '')).length;
            const hitlCount = nodes.filter((n) => n.data?.requiresApproval).length;
            const category = (tr.category as string) || (tr.template_category as string) || '';

            return (
              <Card key={t.id} className="group hover:border-foreground/10 transition-colors animate-fade-in" style={{ animationDelay: `${Math.min(i, 20) * 30}ms` }}>
                <CardContent className="p-5">
                  <div className="flex items-center gap-2 mb-3">
                    <Badge className={cn('text-[10px] border', getProductColor(product))}>
                      <ProductIcon size={10} className="mr-1" aria-hidden="true" />
                      {product}
                    </Badge>
                    {category && (
                      <Badge variant="secondary" className="capitalize text-[10px]">{category.replaceAll('-', ' ')}</Badge>
                    )}
                  </div>
                  <h3 className="text-sm font-semibold mb-1">{t.name}</h3>
                  <p className="text-xs text-muted-foreground line-clamp-2 mb-4">{t.description}</p>

                  {isWorkflow && nodeCount > 0 && (
                    <div className="flex items-center gap-3 text-xs text-muted-foreground mb-4">
                      <span className="flex items-center gap-1"><GitBranch size={10} aria-hidden="true" /> {nodeCount} nodes</span>
                      {aiCount > 0 && <span className="flex items-center gap-1"><Bot size={10} aria-hidden="true" /> {aiCount} AI</span>}
                      {hitlCount > 0 && <span className="flex items-center gap-1"><Shield size={10} aria-hidden="true" /> {hitlCount} gates</span>}
                    </div>
                  )}

                  <Button
                    size="sm"
                    className="w-full"
                    onClick={() => isWorkflow ? handleCloneWorkflow(t.id) : handleUseStatic(t as Parameters<typeof handleUseStatic>[0])}
                    disabled={cloning === t.id}
                    aria-label={isWorkflow ? `Use template ${t.name}` : `Get started with ${t.name}`}
                  >
                    {cloning === t.id ? (
                      <><Loader2 size={12} className="animate-spin" aria-hidden="true" /> Cloning...</>
                    ) : (
                      <><Copy size={12} aria-hidden="true" /> {isWorkflow ? 'Use template' : 'Get started'}</>
                    )}
                  </Button>
                </CardContent>
              </Card>
            );
          })}
        </div>

          {/* Pagination */}
          {totalPages > 1 && (
            <div className="flex items-center justify-between mt-6 pt-4 border-t border-border">
              <span className="text-xs text-muted-foreground">
                Showing {startItem}–{endItem} of {filtered.length}
              </span>
              <div className="flex items-center gap-1">
                <Button variant="ghost" size="sm" className="h-7 w-7 p-0" disabled={safePage <= 1} onClick={() => setPage(1)} title="First page" aria-label="First page">
                  <ChevronsLeft size={14} aria-hidden="true" />
                </Button>
                <Button variant="ghost" size="sm" className="h-7 w-7 p-0" disabled={safePage <= 1} onClick={() => setPage(p => Math.max(1, p - 1))} title="Previous page" aria-label="Previous page">
                  <ChevronLeft size={14} aria-hidden="true" />
                </Button>
                <span className="text-xs px-2 text-muted-foreground">
                  Page {safePage} of {totalPages}
                </span>
                <Button variant="ghost" size="sm" className="h-7 w-7 p-0" disabled={safePage >= totalPages} onClick={() => setPage(p => Math.min(totalPages, p + 1))} title="Next page" aria-label="Next page">
                  <ChevronRight size={14} aria-hidden="true" />
                </Button>
                <Button variant="ghost" size="sm" className="h-7 w-7 p-0" disabled={safePage >= totalPages} onClick={() => setPage(totalPages)} title="Last page" aria-label="Last page">
                  <ChevronsRight size={14} aria-hidden="true" />
                </Button>
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}
