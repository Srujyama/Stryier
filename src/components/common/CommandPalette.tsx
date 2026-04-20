import { useState, useEffect, useCallback, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  LayoutDashboard, Layers, Shield, ScrollText, ClipboardList,
  ShieldCheck, AlertTriangle, Activity, BookOpen, Database,
  DollarSign, FileSearch, Plug, Globe, Settings, CreditCard,
  Search, Command, ArrowRight,
} from 'lucide-react';
import { cn } from '../../lib/utils';

interface CommandItem {
  id: string;
  label: string;
  description: string;
  icon: React.ElementType;
  path: string;
  section: string;
  keywords?: string[];
}

const COMMANDS: CommandItem[] = [
  { id: 'dashboard', label: 'Dashboard', description: 'Governance overview', icon: LayoutDashboard, path: '/dashboard', section: 'Govern', keywords: ['home', 'overview', 'score'] },
  { id: 'registry', label: 'AI Registry', description: 'Agent discovery & compliance', icon: Layers, path: '/ai-registry', section: 'Govern', keywords: ['agents', 'discover'] },
  { id: 'scopes', label: 'Scopes', description: 'Define governance boundaries', icon: Shield, path: '/scopes/new', section: 'Govern', keywords: ['scope', 'boundary'] },
  { id: 'policies', label: 'Policies', description: 'Governance rules', icon: ScrollText, path: '/policies', section: 'Govern', keywords: ['rules', 'gate', 'limit'] },
  { id: 'escalations', label: 'Escalations', description: 'Approval queue', icon: ClipboardList, path: '/approvals', section: 'Govern', keywords: ['approve', 'review', 'pending'] },
  { id: 'compliance', label: 'Compliance', description: 'Framework tracking', icon: ShieldCheck, path: '/compliance', section: 'Govern', keywords: ['framework', 'regulation', 'eu', 'soc2'] },
  { id: 'risk', label: 'Risk', description: 'Risk assessment', icon: AlertTriangle, path: '/risk', section: 'Govern', keywords: ['assess', 'score'] },
  { id: 'runs', label: 'Run Explorer', description: 'Agent execution history', icon: Activity, path: '/runs', section: 'Data', keywords: ['executions', 'history'] },
  { id: 'audit', label: 'Audit Ledger', description: 'Full action history', icon: BookOpen, path: '/audit', section: 'Data', keywords: ['log', 'ledger', 'trail'] },
  { id: 'data', label: 'Data Explorer', description: 'Multi-source browser', icon: Database, path: '/data-explorer', section: 'Data', keywords: ['explore', 'query'] },
  { id: 'costs', label: 'Costs', description: 'Budget & spend analytics', icon: DollarSign, path: '/costs', section: 'Data', keywords: ['budget', 'spend', 'money'] },
  { id: 'memory', label: 'Memory', description: 'Knowledge base', icon: FileSearch, path: '/memory', section: 'Data', keywords: ['knowledge', 'search'] },
  { id: 'platforms', label: 'Platforms', description: 'Connect integrations', icon: Plug, path: '/onboarding', section: 'Connect', keywords: ['zapier', 'n8n', 'make', 'connect'] },
  { id: 'register', label: 'Register Agent', description: 'Add new agent', icon: Globe, path: '/agents/new', section: 'Connect', keywords: ['add', 'new', 'agent'] },
  { id: 'settings', label: 'Settings', description: 'User & workspace', icon: Settings, path: '/settings', section: 'Settings', keywords: ['profile', 'workspace', 'account'] },
  { id: 'billing', label: 'Billing', description: 'Plans & billing', icon: CreditCard, path: '/billing', section: 'Settings', keywords: ['plan', 'upgrade', 'payment'] },
  { id: 'docs', label: 'Documentation', description: 'Getting started & guides', icon: Database, path: 'https://docs.stryda.ai', section: 'Help', keywords: ['help', 'guide', 'docs', 'tutorial'] },
  { id: 'docs-api', label: 'API Reference', description: 'REST API documentation', icon: Globe, path: 'https://docs.stryda.ai/api', section: 'Help', keywords: ['api', 'rest', 'endpoint'] },
  { id: 'docs-platforms', label: 'Platform Guides', description: 'Zapier, n8n, Make setup', icon: Plug, path: 'https://docs.stryda.ai/platforms', section: 'Help', keywords: ['zapier', 'n8n', 'make', 'setup'] },
];

export default function CommandPalette() {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [selectedIndex, setSelectedIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const navigate = useNavigate();

  // Global keyboard shortcut: Cmd+K / Ctrl+K
  useEffect(() => {
    function handleKeyDown(e: KeyboardEvent) {
      if ((e.metaKey || e.ctrlKey) && e.key === 'k') {
        e.preventDefault();
        setOpen(prev => !prev);
      }
      if (e.key === 'Escape') {
        setOpen(false);
      }
    }
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, []);

  // Focus input on open
  useEffect(() => {
    if (open) {
      setQuery('');
      setSelectedIndex(0);
      const timer = setTimeout(() => inputRef.current?.focus(), 50);
      return () => clearTimeout(timer);
    }
  }, [open]);

  // Recent pages from localStorage
  const getRecent = (): string[] => {
    try { return JSON.parse(localStorage.getItem('stryda-recent-pages') || '[]'); } catch { return []; }
  };
  const addRecent = (path: string) => {
    try {
      const recent = getRecent().filter(p => p !== path);
      recent.unshift(path);
      localStorage.setItem('stryda-recent-pages', JSON.stringify(recent.slice(0, 5)));
    } catch { /* ignore */ }
  };

  const filtered = query.trim()
    ? COMMANDS.filter(cmd => {
        const q = query.toLowerCase();
        return (
          cmd.label.toLowerCase().includes(q) ||
          cmd.description.toLowerCase().includes(q) ||
          cmd.section.toLowerCase().includes(q) ||
          cmd.keywords?.some(k => k.includes(q))
        );
      })
    : COMMANDS;

  // When no query, show recent pages first
  const recentPaths = !query.trim() ? getRecent() : [];
  const recentCommands = recentPaths.map(p => COMMANDS.find(c => c.path === p)).filter(Boolean) as CommandItem[];

  // Group by section (with "Recent" section prepended when applicable)
  const sections = filtered.reduce<Record<string, CommandItem[]>>((acc, cmd) => {
    (acc[cmd.section] ??= []).push(cmd);
    return acc;
  }, {});

  const flatList = Object.values(sections).flat();

  const handleSelect = useCallback((cmd: CommandItem) => {
    setOpen(false);
    addRecent(cmd.path);
    if (/^https?:\/\//i.test(cmd.path)) {
      window.location.href = cmd.path;
    } else {
      navigate(cmd.path);
    }
  }, [navigate]);

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setSelectedIndex(prev => Math.min(prev + 1, flatList.length - 1));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setSelectedIndex(prev => Math.max(prev - 1, 0));
    } else if (e.key === 'Enter' && flatList[selectedIndex]) {
      e.preventDefault();
      handleSelect(flatList[selectedIndex]);
    }
  };

  // Scroll selected item into view
  useEffect(() => {
    const el = listRef.current?.querySelector(`[data-index="${selectedIndex}"]`);
    el?.scrollIntoView({ block: 'nearest' });
  }, [selectedIndex]);

  if (!open) return null;

  return (
    <>
      {/* Backdrop */}
      <div
        className="fixed inset-0 z-[60] bg-black/40 backdrop-blur-sm animate-fade-in"
        onClick={() => setOpen(false)}
        aria-hidden="true"
      />

      {/* Palette */}
      <div className="fixed inset-0 z-[60] flex items-start justify-center pt-[15vh] px-4 pointer-events-none">
        <div
          className="pointer-events-auto w-full max-w-lg bg-card border border-border rounded-2xl shadow-2xl overflow-hidden animate-scale-in"
          role="dialog"
          aria-label="Command palette"
        >
          {/* Search input */}
          <div className="flex items-center gap-3 px-4 border-b border-border">
            <Search size={16} className="text-muted-foreground shrink-0" aria-hidden="true" />
            <input
              ref={inputRef}
              type="text"
              value={query}
              onChange={e => { setQuery(e.target.value); setSelectedIndex(0); }}
              onKeyDown={handleKeyDown}
              placeholder="Search pages..."
              className="flex-1 h-12 bg-transparent text-sm text-foreground placeholder:text-muted-foreground outline-none"
              aria-label="Search pages"
            />
            <kbd className="hidden sm:inline-flex items-center gap-0.5 px-1.5 py-0.5 text-[10px] text-muted-foreground bg-muted rounded font-mono">
              esc
            </kbd>
          </div>

          {/* Results list */}
          <div ref={listRef} className="max-h-[50vh] overflow-y-auto p-2" role="listbox">
            {flatList.length === 0 ? (
              <div className="text-center py-8">
                <p className="text-sm text-muted-foreground">No results found</p>
              </div>
            ) : (
              <>
              {/* Recent pages (only when no search query) */}
              {recentCommands.length > 0 && !query.trim() && (
                <div>
                  <p className="px-2 pt-2 pb-1 text-[10px] font-semibold uppercase tracking-widest text-muted-foreground/70">
                    Recent
                  </p>
                  {recentCommands.map(cmd => {
                    const idx = flatList.indexOf(cmd);
                    return (
                      <button
                        key={`recent-${cmd.id}`}
                        onClick={() => handleSelect(cmd)}
                        className="flex items-center gap-3 w-full px-3 py-2 rounded-lg text-left transition-colors text-muted-foreground hover:bg-accent/50"
                      >
                        <cmd.icon size={16} className="shrink-0" aria-hidden="true" />
                        <span className="text-sm font-medium truncate">{cmd.label}</span>
                      </button>
                    );
                  })}
                  <div className="mx-2 my-1 border-t border-border/50" />
                </div>
              )}
              {Object.entries(sections).map(([section, items]) => (
                <div key={section}>
                  <p className="px-2 pt-2 pb-1 text-[10px] font-semibold uppercase tracking-widest text-muted-foreground/70">
                    {section}
                  </p>
                  {items.map(cmd => {
                    const idx = flatList.indexOf(cmd);
                    const isSelected = idx === selectedIndex;
                    return (
                      <button
                        key={cmd.id}
                        data-index={idx}
                        role="option"
                        aria-selected={isSelected}
                        onClick={() => handleSelect(cmd)}
                        onMouseEnter={() => setSelectedIndex(idx)}
                        className={cn(
                          'flex items-center gap-3 w-full px-3 py-2.5 rounded-lg text-left transition-colors',
                          isSelected ? 'bg-accent text-foreground' : 'text-muted-foreground hover:bg-accent/50',
                        )}
                      >
                        <cmd.icon size={16} className="shrink-0" aria-hidden="true" />
                        <div className="flex-1 min-w-0">
                          <p className="text-sm font-medium truncate">{cmd.label}</p>
                          <p className="text-[11px] text-muted-foreground/70 truncate">{cmd.description}</p>
                        </div>
                        {isSelected && (
                          <ArrowRight size={12} className="text-muted-foreground shrink-0" aria-hidden="true" />
                        )}
                      </button>
                    );
                  })}
                </div>
              ))}
              </>
            )}
          </div>

          {/* Footer hint */}
          <div className="flex items-center justify-between px-4 py-2 border-t border-border text-[10px] text-muted-foreground/60">
            <span className="flex items-center gap-1">
              <Command size={10} aria-hidden="true" /> Arrow keys to navigate
            </span>
            <span className="flex items-center gap-2">
              <span>Enter to select</span>
              <span className="text-muted-foreground/40">|</span>
              <span>? for shortcuts</span>
            </span>
          </div>
        </div>
      </div>
    </>
  );
}
