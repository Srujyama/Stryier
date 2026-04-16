import { useEffect, useState, useRef, useCallback } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import {
  ArrowLeft, Save, Loader2, Settings, BookOpen, Palette, Rocket,
  Copy, Check, Send, Bot, ToggleLeft, ToggleRight, MessageSquare,
  Shield, PhoneForwarded, BarChart3, List, FileDown, Star, Search,
  ChevronDown, ChevronRight, X, AlertTriangle, Clock, Eye, Globe,
} from 'lucide-react';
import { guardDemo } from '../lib/demoGuard';
import { auth } from '../lib/firebase';
import { authedFetch as apiFetch, waitForAuth } from '../lib/authedFetch';
import { Button } from '../components/ui/button';
import { Card } from '../components/ui/card';
import { Badge } from '../components/ui/badge';
import { Input } from '../components/ui/input';
import { Textarea } from '../components/ui/textarea';
import { ChatbotDeployPanel } from '../components/common/IntegrationSnippets';

interface Chatbot {
  id: string;
  name: string;
  instructions: string;
  model: string;
  is_active: boolean;
  welcome_message: string;
  knowledge: string;
  primary_color: string;
  position: 'bottom-right' | 'bottom-left';
  avatar_url: string;
  embed_id: string;
  conversation_count: number;
  created_at: string;
}

interface ChatMessage {
  role: 'user' | 'assistant';
  content: string;
}

interface ModerationLog {
  violation_type: string;
  action_taken: string;
  direction: string;
  message_text: string;
  confidence: number;
  created_at: string;
}

interface FeedbackItem {
  rating: number;
  comment: string;
  conversation_id: string;
  message_index: number;
  created_at: string;
}

interface AnalyticsData {
  total_conversations: number;
  total_messages: number;
  avg_messages_per_session: number;
  active_today: number;
  avg_rating: number;
  moderation_flags: number;
  escalation_count: number;
}

interface ConversationItem {
  session_id: string;
  message_count: number;
  status: string;
  created_at: string;
  messages?: { role: string; content: string; timestamp: string }[];
}

interface ModerationConfig {
  block_profanity: boolean;
  block_topics: string[];
  escalation_threshold: number;
  quality_monitoring: boolean;
}

interface EscalationConfig {
  enabled: boolean;
  email: string;
  slack_channel: string;
  workflow_id: string;
  auto_escalate_after_messages: number;
}

const backendUrl = import.meta.env.VITE_BACKEND_URL || 'https://stryda.ai';

async function apiBlobFetch(path: string): Promise<Blob> {
  await waitForAuth();
  const token = await auth.currentUser?.getIdToken();
  if (!token) throw new Error('Not authenticated');
  const res = await fetch(`${backendUrl}${path}`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!res.ok) {
    const body = await res.text();
    throw new Error(body || `Request failed (${res.status})`);
  }
  return res.blob();
}

const MODELS = [
  { value: 'claude-sonnet-4-20250514', label: 'Claude Sonnet 4' },
  { value: 'gpt-4o', label: 'GPT-4o' },
  { value: 'gpt-4o-mini', label: 'GPT-4o Mini' },
  { value: 'claude-haiku-3-20250722', label: 'Claude Haiku 3' },
];

type Tab = 'setup' | 'knowledge' | 'appearance' | 'deploy' | 'governance';

const TABS: { key: Tab; label: string; icon: typeof Settings }[] = [
  { key: 'setup', label: 'Setup', icon: Settings },
  { key: 'knowledge', label: 'Knowledge', icon: BookOpen },
  { key: 'appearance', label: 'Appearance', icon: Palette },
  { key: 'deploy', label: 'Deploy', icon: Rocket },
  { key: 'governance', label: 'Governance', icon: Shield },
];

/** Returns true if white text should be used on the given hex color. */
function shouldUseWhiteText(hexColor: string): boolean {
  const hex = hexColor.replace('#', '');
  const r = parseInt(hex.substring(0, 2), 16);
  const g = parseInt(hex.substring(2, 4), 16);
  const b = parseInt(hex.substring(4, 6), 16);
  const luminance = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
  return luminance < 0.55;
}

function formatDate(dateStr: string): string {
  try {
    return new Date(dateStr).toLocaleString(undefined, {
      month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit',
    });
  } catch {
    return dateStr;
  }
}

function StarRating({ rating }: { rating: number }) {
  return (
    <span className="inline-flex gap-0.5">
      {[1, 2, 3, 4, 5].map(i => (
        <Star
          key={i}
          size={12}
          className={i <= rating ? 'text-yellow-400 fill-yellow-400' : 'text-muted-foreground/30'}
          aria-hidden="true"
        />
      ))}
    </span>
  );
}

/* ──────────────────── Collapsible Section ──────────────────── */
function CollapsibleSection({
  title, icon: Icon, defaultOpen = false, children,
}: {
  title: string;
  icon: typeof Shield;
  defaultOpen?: boolean;
  children: React.ReactNode;
}) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <Card className="shadow-sm">
      <button
        onClick={() => setOpen(o => !o)}
        aria-expanded={open}
        className="w-full flex items-center gap-3 px-5 py-4 text-left hover:bg-accent/30 transition-colors"
      >
        <Icon size={16} className="text-primary shrink-0" aria-hidden="true" />
        <span className="text-sm font-semibold text-foreground flex-1">{title}</span>
        {open ? <ChevronDown size={16} className="text-muted-foreground" aria-hidden="true" /> : <ChevronRight size={16} className="text-muted-foreground" aria-hidden="true" />}
      </button>
      {open && <div className="px-5 pb-5 pt-1 border-t border-border">{children}</div>}
    </Card>
  );
}

/* ──────────────────── Tag/Chip Input ──────────────────── */
function TagInput({ tags, onChange }: { tags: string[]; onChange: (t: string[]) => void }) {
  const [inputVal, setInputVal] = useState('');
  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if ((e.key === 'Enter' || e.key === ',') && inputVal.trim()) {
      e.preventDefault();
      const tag = inputVal.trim().toLowerCase();
      if (!tags.includes(tag)) onChange([...tags, tag]);
      setInputVal('');
    } else if (e.key === 'Backspace' && !inputVal && tags.length) {
      onChange(tags.slice(0, -1));
    }
  };
  return (
    <div className="flex flex-wrap gap-1.5 p-2 bg-muted border border-border rounded-lg min-h-[40px]">
      {tags.map(tag => (
        <span key={tag} className="inline-flex items-center gap-1 px-2 py-0.5 bg-primary/15 text-primary text-xs rounded-md font-medium">
          {tag}
          <button onClick={() => onChange(tags.filter(t => t !== tag))} className="hover:text-destructive" aria-label={`Remove ${tag}`}>
            <X size={10} aria-hidden="true" />
          </button>
        </span>
      ))}
      <input
        value={inputVal}
        onChange={e => setInputVal(e.target.value)}
        onKeyDown={handleKeyDown}
        placeholder={tags.length === 0 ? 'Type topic and press Enter...' : ''}
        className="bg-transparent outline-none text-sm text-foreground flex-1 min-w-[120px]"
      />
    </div>
  );
}

/* ════════════════════════════════════════════════════════════ */
/*                      MAIN COMPONENT                        */
/* ════════════════════════════════════════════════════════════ */

export default function ChatbotEditorPage() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();

  // Mounted ref (guard setState after unmount)
  const mountedRef = useRef(true);
  useEffect(() => {
    return () => { mountedRef.current = false; };
  }, []);

  const [chatbot, setChatbot] = useState<Chatbot | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [activeTab, setActiveTab] = useState<Tab>('setup');
  const [toast, setToast] = useState<{ type: 'success' | 'error'; message: string } | null>(null);

  // Form state
  const [name, setName] = useState('');
  const [instructions, setInstructions] = useState('');
  const [model, setModel] = useState('claude-sonnet-4-20250514');
  const [welcomeMessage, setWelcomeMessage] = useState('');
  const [knowledge, setKnowledge] = useState('');
  const [primaryColor, setPrimaryColor] = useState('#7c3aed');
  const [position, setPosition] = useState<'bottom-right' | 'bottom-left'>('bottom-right');
  const [avatarUrl, setAvatarUrl] = useState('');
  const [isActive, setIsActive] = useState(false);

  // Test chat state
  const [chatMessages, setChatMessages] = useState<ChatMessage[]>([]);
  const [chatInput, setChatInput] = useState('');
  const [chatSending, setChatSending] = useState(false);
  const chatEndRef = useRef<HTMLDivElement>(null);

  // Clipboard state
  const [copied, setCopied] = useState(false);

  // URL fetch for knowledge
  const [fetchUrl, setFetchUrl] = useState('');
  const [fetchingUrl, setFetchingUrl] = useState(false);

  // ── Governance state ──
  const [moderationEnabled, setModerationEnabled] = useState(false);
  const [moderationConfig, setModerationConfig] = useState<ModerationConfig>({
    block_profanity: true, block_topics: [], escalation_threshold: 3, quality_monitoring: false,
  });
  const [moderationSaving, setModerationSaving] = useState(false);

  const [escalationConfig, setEscalationConfig] = useState<EscalationConfig>({
    enabled: false, email: '', slack_channel: '', workflow_id: '', auto_escalate_after_messages: 5,
  });
  const [escalationSaving, setEscalationSaving] = useState(false);

  const [analytics, setAnalytics] = useState<AnalyticsData | null>(null);
  const [analyticsLoading, setAnalyticsLoading] = useState(false);

  const [feedback, setFeedback] = useState<FeedbackItem[]>([]);
  const [feedbackLoading, setFeedbackLoading] = useState(false);

  const [moderationLogs, setModerationLogs] = useState<ModerationLog[]>([]);
  const [modLogsLoading, setModLogsLoading] = useState(false);

  const [conversations, setConversations] = useState<ConversationItem[]>([]);
  const [convLoading, setConvLoading] = useState(false);
  const [convSearch, setConvSearch] = useState('');
  const [convStatus, setConvStatus] = useState('');
  const [convOffset, setConvOffset] = useState(0);
  const [expandedConv, setExpandedConv] = useState<string | null>(null);

  const [exporting, setExporting] = useState(false);
  const [governanceError, setGovernanceError] = useState('');

  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const showToast = useCallback((type: 'success' | 'error', message: string) => {
    if (!mountedRef.current) return;
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    setToast({ type, message });
    toastTimerRef.current = setTimeout(() => {
      if (mountedRef.current) setToast(null);
      toastTimerRef.current = null;
    }, 3000);
  }, []);

  useEffect(() => {
    return () => {
      if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    };
  }, []);

  // ── Load chatbot ──
  const fetchChatbot = useCallback(() => {
    if (!id) return;
    setLoading(true);
    setLoadError(null);
    apiFetch<Chatbot>(`/api/chatbots/${id}`)
      .then((data) => {
        setChatbot(data);
        setName(data.name || '');
        setInstructions(data.instructions || '');
        setModel(data.model || 'claude-sonnet-4-20250514');
        setWelcomeMessage(data.welcome_message || '');
        setKnowledge(data.knowledge || '');
        setPrimaryColor(data.primary_color || '#7c3aed');
        setPosition(data.position || 'bottom-right');
        setAvatarUrl(data.avatar_url || '');
        setIsActive(data.is_active ?? false);
      })
      .catch((e) => {
        setLoadError((e as Error).message || 'Failed to load chatbot');
      })
      .finally(() => setLoading(false));
  }, [id]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => { fetchChatbot(); }, [fetchChatbot]);

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [chatMessages]);

  // ── Load governance data when tab switches ──
  const loadGovernanceData = useCallback(() => {
    if (!id) return;
    setGovernanceError('');

    // Analytics
    setAnalyticsLoading(true);
    apiFetch<AnalyticsData>(`/api/chatbots/${id}/analytics`)
      .then(setAnalytics)
      .catch((e) => {
        if (import.meta.env.DEV) console.error('[ChatbotEditor] analytics:', e);
        setGovernanceError((e as Error).message || 'Failed to load analytics');
      })
      .finally(() => setAnalyticsLoading(false));

    // Feedback
    setFeedbackLoading(true);
    apiFetch<FeedbackItem[] | { feedback: FeedbackItem[] }>(`/api/chatbots/${id}/feedback`)
      .then(data => setFeedback(Array.isArray(data) ? data : data.feedback ?? []))
      .catch((e) => {
        if (import.meta.env.DEV) console.error('[ChatbotEditor] feedback:', e);
        setFeedback([]);
        setGovernanceError(prev => prev || (e as Error).message || 'Failed to load feedback');
      })
      .finally(() => setFeedbackLoading(false));

    // Moderation logs
    setModLogsLoading(true);
    apiFetch<ModerationLog[] | { logs: ModerationLog[] }>(`/api/chatbots/${id}/moderation-logs`)
      .then(data => setModerationLogs(Array.isArray(data) ? data : data.logs ?? []))
      .catch((e) => {
        if (import.meta.env.DEV) console.error('[ChatbotEditor] moderation-logs:', e);
        setModerationLogs([]);
        setGovernanceError(prev => prev || (e as Error).message || 'Failed to load moderation logs');
      })
      .finally(() => setModLogsLoading(false));

    // Conversations
    loadConversations();
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);

  useEffect(() => {
    if (activeTab === 'governance') loadGovernanceData();
  }, [activeTab, loadGovernanceData]);

  const loadConversations = useCallback(() => {
    if (!id) return;
    setConvLoading(true);
    const params = new URLSearchParams({ limit: '20', offset: String(convOffset) });
    if (convSearch) params.set('search', convSearch);
    if (convStatus) params.set('status', convStatus);
    apiFetch<ConversationItem[] | { conversations: ConversationItem[] }>(`/api/chatbots/${id}/conversations?${params}`)
      .then(data => setConversations(Array.isArray(data) ? data : data.conversations ?? []))
      .catch((e) => {
        if (import.meta.env.DEV) console.error('[ChatbotEditor] conversations:', e);
        setConversations([]);
        setGovernanceError(prev => prev || (e as Error).message || 'Failed to load conversations');
      })
      .finally(() => setConvLoading(false));
  }, [id, convSearch, convStatus, convOffset]);

  // ── Save handlers ──
  const handleSave = async () => {
    if (!guardDemo('save chatbots')) return;
    if (!id || saving) return;
    if (!model) { showToast('error', 'Please select a model'); return; }
    setSaving(true);
    try {
      const updated = await apiFetch<Chatbot>(`/api/chatbots/${id}`, {
        method: 'PUT',
        body: JSON.stringify({
          name, instructions, model,
          welcome_message: welcomeMessage, knowledge,
          primary_color: primaryColor, position,
          avatar_url: avatarUrl, is_active: isActive,
        }),
      });
      if (!mountedRef.current) return;
      setChatbot(updated);
      showToast('success', 'Chatbot saved');
    } catch (e) {
      if (!mountedRef.current) return;
      showToast('error', `Save failed: ${(e as Error).message}`);
    } finally {
      if (mountedRef.current) setSaving(false);
    }
  };

  const handleFetchUrl = async () => {
    const url = fetchUrl.trim();
    if (!url || fetchingUrl) return;
    if (!/^https?:\/\/.+/i.test(url)) {
      showToast('error', 'Please enter a valid URL starting with http:// or https://');
      return;
    }
    setFetchingUrl(true);
    try {
      const result = await apiFetch<{ text: string; title?: string }>('/api/chatbots/scrape-url', {
        method: 'POST',
        body: JSON.stringify({ url }),
      });
      if (!mountedRef.current) return;
      const text = (result.text || '').trim();
      if (!text) {
        showToast('error', 'No text content found at that URL');
      } else {
        const header = `\n\n--- Fetched from: ${url} ---\n`;
        setKnowledge(prev => prev + header + text);
        setFetchUrl('');
        showToast('success', `Added ${text.length.toLocaleString()} characters from ${result.title || url}`);
      }
    } catch (e) {
      if (!mountedRef.current) return;
      showToast('error', `Failed to fetch URL: ${(e as Error).message}`);
    } finally {
      if (mountedRef.current) setFetchingUrl(false);
    }
  };

  const handleSaveModeration = async () => {
    if (!guardDemo('save moderation settings')) return;
    if (!id || moderationSaving) return;
    setModerationSaving(true);
    try {
      await apiFetch(`/api/chatbots/${id}/moderation`, {
        method: 'PUT',
        body: JSON.stringify({
          moderation_enabled: moderationEnabled,
          moderation_config: moderationConfig,
        }),
      });
      if (!mountedRef.current) return;
      showToast('success', 'Moderation settings saved');
    } catch (e) {
      if (!mountedRef.current) return;
      showToast('error', `Failed: ${(e as Error).message}`);
    } finally {
      if (mountedRef.current) setModerationSaving(false);
    }
  };

  const handleSaveEscalation = async () => {
    if (!guardDemo('save escalation settings')) return;
    if (!id || escalationSaving) return;
    setEscalationSaving(true);
    try {
      await apiFetch(`/api/chatbots/${id}/escalation`, {
        method: 'PUT',
        body: JSON.stringify({ escalation_config: escalationConfig }),
      });
      if (!mountedRef.current) return;
      showToast('success', 'Escalation settings saved');
    } catch (e) {
      if (!mountedRef.current) return;
      showToast('error', `Failed: ${(e as Error).message}`);
    } finally {
      if (mountedRef.current) setEscalationSaving(false);
    }
  };

  const handleExport = async () => {
    if (!id || exporting) return;
    setExporting(true);
    try {
      const blob = await apiBlobFetch(`/api/chatbots/${id}/export`);
      if (!mountedRef.current) return;
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `chatbot-${id}-export.json`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      showToast('success', 'Export downloaded');
    } catch (e) {
      if (!mountedRef.current) return;
      showToast('error', `Export failed: ${(e as Error).message}`);
    } finally {
      if (mountedRef.current) setExporting(false);
    }
  };

  const handleTestSend = async () => {
    if (!guardDemo('test chatbots')) return;
    if (!chatInput.trim() || chatSending || !id) return;
    if (!model) { showToast('error', 'Please select a model before testing'); return; }
    const userMsg: ChatMessage = { role: 'user', content: chatInput.trim() };
    setChatMessages(prev => [...prev, userMsg]);
    setChatInput('');
    setChatSending(true);
    try {
      const res = await apiFetch<{ response: string }>(`/api/chatbots/${id}/test`, {
        method: 'POST',
        body: JSON.stringify({ message: userMsg.content }),
      });
      if (!mountedRef.current) return;
      setChatMessages(prev => [...prev, { role: 'assistant', content: res.response ?? '' }]);
    } catch (e) {
      if (!mountedRef.current) return;
      setChatMessages(prev => [...prev, { role: 'assistant', content: `Error: ${(e as Error).message}` }]);
    } finally {
      if (mountedRef.current) setChatSending(false);
    }
  };

  const copiedTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const handleCopyEmbed = () => {
    const embedCode = `<script src="https://stryda.ai/embed.js" data-chatbot-id="${chatbot?.embed_id || id}"></script>`;
    navigator.clipboard.writeText(embedCode);
    setCopied(true);
    if (copiedTimerRef.current) clearTimeout(copiedTimerRef.current);
    copiedTimerRef.current = setTimeout(() => {
      if (mountedRef.current) setCopied(false);
      copiedTimerRef.current = null;
    }, 2000);
  };
  useEffect(() => {
    return () => {
      if (copiedTimerRef.current) clearTimeout(copiedTimerRef.current);
    };
  }, []);

  const widgetTextColor = shouldUseWhiteText(primaryColor) ? '#ffffff' : '#1a1a1a';
  const widgetSubTextColor = shouldUseWhiteText(primaryColor) ? 'rgba(255,255,255,0.6)' : 'rgba(0,0,0,0.5)';

  if (loadError) {
    return (
      <div className="min-h-screen bg-background flex items-center justify-center">
        <div className="text-center max-w-sm mx-4">
          <AlertTriangle size={32} className="text-destructive mx-auto mb-4" aria-hidden="true" />
          <h2 className="text-lg font-semibold mb-2">Failed to load chatbot</h2>
          <p role="alert" className="text-sm text-muted-foreground mb-6">{loadError}</p>
          <div className="flex justify-center gap-3">
            <Button onClick={fetchChatbot}>Try again</Button>
            <Button variant="outline" onClick={() => navigate('/chatbots')}>
              <ArrowLeft size={14} className="mr-1.5" aria-hidden="true" /> Back to Chatbots
            </Button>
          </div>
        </div>
      </div>
    );
  }

  if (loading || !chatbot) {
    return (
      <div className="h-screen flex flex-col bg-background">
        {/* Skeleton header */}
        <div className="bg-card border-b border-border px-6 py-3 flex items-center gap-4 shrink-0">
          <div className="w-8 h-8 rounded-lg bg-muted animate-pulse" />
          <div className="w-8 h-8 rounded-lg bg-muted animate-pulse" />
          <div className="flex-1 space-y-1.5">
            <div className="h-4 w-36 bg-muted animate-pulse rounded" />
            <div className="h-3 w-20 bg-muted animate-pulse rounded" />
          </div>
          <div className="h-6 w-16 bg-muted animate-pulse rounded-full" />
        </div>
        {/* Skeleton tabs */}
        <div className="bg-card border-b border-border px-6 flex gap-4 shrink-0 py-3">
          {Array.from({ length: 5 }).map((_, i) => (
            <div key={i} className="h-5 w-16 bg-muted animate-pulse rounded" />
          ))}
        </div>
        {/* Skeleton form content */}
        <div className="flex-1 overflow-hidden">
          <div className="max-w-2xl mx-auto px-8 py-8 space-y-6">
            {[{ label: 10, input: 10 }, { label: 14, input: 48 }, { label: 8, input: 10 }, { label: 12, input: 10 }].map((field, i) => (
              <div key={i} className="space-y-2">
                <div className="h-3 bg-muted animate-pulse rounded" style={{ width: `${field.label * 8}px` }} />
                <div className="bg-muted animate-pulse rounded-lg" style={{ height: `${field.input * 4}px` }} />
              </div>
            ))}
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="h-screen flex flex-col bg-background">
      {/* Header */}
      <div className="bg-card border-b border-border px-6 py-3 flex items-center gap-4 shrink-0">
        <button
          onClick={() => navigate('/chatbots')}
          className="p-1.5 hover:bg-accent rounded-lg text-muted-foreground hover:text-foreground transition-colors"
          aria-label="Back to chatbots"
        >
          <ArrowLeft size={18} aria-hidden="true" />
        </button>

        <div className="w-8 h-8 rounded-lg bg-primary/10 flex items-center justify-center">
          <Bot size={16} className="text-primary" aria-hidden="true" />
        </div>

        <div className="flex-1 min-w-0">
          <h1 className="text-base font-semibold text-foreground truncate">{name || 'Untitled Chatbot'}</h1>
          <p className="text-[11px] text-muted-foreground">Chatbot editor</p>
        </div>

        {/* Toast */}
        {toast && (
          <div className={`flex items-center gap-2 px-3 py-1.5 rounded-lg text-xs font-medium animate-slide-in-right ${
            toast.type === 'error'
              ? 'bg-destructive/10 border border-destructive/20 text-destructive'
              : 'bg-primary/10 border border-primary/20 text-primary'
          }`} role="alert">
            {toast.type === 'error' ? '!' : <Check size={12} aria-hidden="true" />}
            {toast.message}
          </div>
        )}

        <Badge variant={isActive ? 'success' : 'secondary'}>
          {isActive ? 'Active' : 'Inactive'}
        </Badge>
      </div>

      {/* Tab bar */}
      <div className="bg-card border-b border-border px-6 flex gap-1 shrink-0 overflow-x-auto" role="tablist" aria-label="Chatbot editor sections">
        {TABS.map(tab => {
          const Icon = tab.icon;
          return (
            <button
              key={tab.key}
              role="tab"
              aria-selected={activeTab === tab.key}
              onClick={() => setActiveTab(tab.key)}
              className={`flex items-center gap-1.5 px-4 py-3 text-xs font-medium border-b-2 transition-colors whitespace-nowrap ${
                activeTab === tab.key
                  ? 'border-primary text-primary'
                  : 'border-transparent text-muted-foreground hover:text-foreground'
              }`}
            >
              <Icon size={13} aria-hidden="true" />
              {tab.label}
            </button>
          );
        })}
      </div>

      {/* Content */}
      <div className="flex-1 overflow-y-auto bg-background max-h-[calc(100vh-120px)]">
        {/* -- Setup Tab -- */}
        {activeTab === 'setup' && (
          <div role="tabpanel" aria-label="Setup" className="max-w-2xl mx-auto px-4 sm:px-8 py-8 space-y-6 animate-fade-in">
            <div>
              <label className="block text-xs font-medium text-muted-foreground uppercase tracking-wider mb-2">Name</label>
              <Input value={name} onChange={e => setName(e.target.value)} placeholder="e.g. Support Bot, Sales Assistant" aria-label="Chatbot name" />
            </div>

            <div>
              <label className="block text-xs font-medium text-muted-foreground uppercase tracking-wider mb-2">Instructions</label>
              <p className="text-xs text-muted-foreground mb-1">Define your chatbot's persona, behavior, and rules</p>
              <p className="text-[11px] text-muted-foreground/70 mb-2 leading-relaxed">
                Tell your chatbot how to behave. Example: "You are a helpful assistant for [company]. Answer questions using the knowledge base. Be concise and friendly. If you don't know, say so."
              </p>
              <Textarea
                value={instructions}
                onChange={e => setInstructions(e.target.value)}
                placeholder="You are a friendly customer support agent for..."
                rows={8}
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-muted-foreground uppercase tracking-wider mb-2">Model</label>
              <select
                value={model}
                onChange={e => setModel(e.target.value)}
                aria-label="AI model"
                className="w-full px-3 py-2 bg-muted border border-border rounded-lg text-sm text-foreground focus:ring-2 focus:ring-ring outline-none transition-colors"
              >
                {MODELS.map(m => (
                  <option key={m.value} value={m.value}>{m.label}</option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-muted-foreground uppercase tracking-wider mb-2">Welcome Message</label>
              <Input
                value={welcomeMessage}
                onChange={e => setWelcomeMessage(e.target.value)}
                placeholder="Hi! How can I help you today?"
              />
            </div>

            <Button onClick={handleSave} disabled={saving} className="gap-1.5 shadow-sm">
              {saving ? <><Loader2 size={14} className="animate-spin" aria-hidden="true" /> Saving...</> : <><Save size={14} aria-hidden="true" /> Save</>}
            </Button>
          </div>
        )}

        {/* -- Knowledge Tab -- */}
        {activeTab === 'knowledge' && (
          <div role="tabpanel" aria-label="Knowledge" className="max-w-2xl mx-auto px-4 sm:px-8 py-8 space-y-6 animate-fade-in">
            <div>
              <h2 className="text-lg font-semibold text-foreground mb-1">Knowledge Base</h2>
              <p className="text-sm text-muted-foreground mb-4">
                Paste information your chatbot should know about. This content will be included in the chatbot's context when answering questions.
              </p>
              <Textarea
                value={knowledge}
                onChange={e => setKnowledge(e.target.value)}
                placeholder="Paste your FAQ, product docs, company info, pricing details, or any other knowledge here..."
                rows={14}
                className="font-mono text-xs"
              />
              <p className="text-xs text-muted-foreground mt-2">
                {knowledge.length.toLocaleString()} characters
              </p>
            </div>

            {/* Fetch from URL */}
            <div>
              <h3 className="text-sm font-medium text-foreground mb-2 flex items-center gap-1.5">
                <Globe size={14} aria-hidden="true" /> Import from URL
              </h3>
              <p className="text-xs text-muted-foreground mb-3">
                Fetch text content from a webpage and append it to the knowledge base.
              </p>
              <div className="flex gap-2">
                <Input
                  value={fetchUrl}
                  onChange={e => setFetchUrl(e.target.value)}
                  placeholder="https://example.com/docs"
                  className="flex-1 text-sm"
                  onKeyDown={e => { if (e.key === 'Enter') handleFetchUrl(); }}
                  aria-label="URL to fetch knowledge from"
                />
                <Button onClick={handleFetchUrl} disabled={fetchingUrl || !fetchUrl.trim()} variant="outline" className="gap-1.5 shrink-0">
                  {fetchingUrl ? <><Loader2 size={14} className="animate-spin" aria-hidden="true" /> Fetching...</> : <><Globe size={14} aria-hidden="true" /> Fetch</>}
                </Button>
              </div>
            </div>

            <Button onClick={handleSave} disabled={saving} className="gap-1.5 shadow-sm">
              {saving ? <><Loader2 size={14} className="animate-spin" aria-hidden="true" /> Saving...</> : <><Save size={14} aria-hidden="true" /> Save</>}
            </Button>
          </div>
        )}

        {/* -- Appearance Tab -- */}
        {activeTab === 'appearance' && (
          <div role="tabpanel" aria-label="Appearance" className="max-w-5xl mx-auto p-8 animate-fade-in">
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-8">
              {/* Settings */}
              <div className="space-y-6">
                <h2 className="text-lg font-semibold text-foreground">Widget Appearance</h2>

                {/* Color */}
                <div>
                  <label className="block text-xs font-medium text-muted-foreground uppercase tracking-wider mb-2">Brand Color</label>
                  <div className="flex items-center gap-3">
                    <input type="color" value={primaryColor} onChange={e => setPrimaryColor(e.target.value)} className="w-10 h-10 rounded-lg border border-border cursor-pointer bg-transparent" aria-label="Brand color picker" />
                    <Input value={primaryColor} onChange={e => setPrimaryColor(e.target.value)} placeholder="#7c3aed" className="w-32 font-mono text-sm" />
                  </div>
                  <div className="flex gap-2 mt-3">
                    {['#7c3aed', '#2563eb', '#059669', '#dc2626', '#d97706', '#0891b2', '#ec4899', '#000000'].map(c => (
                      <button
                        key={c}
                        onClick={() => setPrimaryColor(c)}
                        aria-label={`Set color to ${c}`}
                        aria-pressed={primaryColor === c}
                        className="w-7 h-7 rounded-full border-2 transition-all hover:scale-110"
                        style={{
                          backgroundColor: c,
                          borderColor: primaryColor === c ? 'hsl(var(--foreground))' : 'transparent',
                          boxShadow: primaryColor === c ? `0 0 0 2px hsl(var(--background)), 0 0 0 4px ${c}` : 'none',
                        }}
                      />
                    ))}
                  </div>
                </div>

                {/* Position */}
                <div>
                  <label className="block text-xs font-medium text-muted-foreground uppercase tracking-wider mb-2">Widget Position</label>
                  <div className="grid grid-cols-2 gap-2" role="radiogroup" aria-label="Widget position">
                    {(['bottom-right', 'bottom-left'] as const).map(pos => (
                      <button
                        key={pos}
                        onClick={() => setPosition(pos)}
                        role="radio"
                        aria-checked={position === pos}
                        className={`px-4 py-2.5 text-xs rounded-lg border transition-colors capitalize ${
                          position === pos
                            ? 'border-primary bg-primary/10 text-primary'
                            : 'border-border text-muted-foreground hover:text-foreground hover:bg-accent/50'
                        }`}
                      >
                        {pos.replace('-', ' ')}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Avatar */}
                <div>
                  <label className="block text-xs font-medium text-muted-foreground uppercase tracking-wider mb-2">Avatar URL</label>
                  <Input value={avatarUrl} onChange={e => setAvatarUrl(e.target.value)} placeholder="https://example.com/avatar.png" />
                  <p className="text-[11px] text-muted-foreground mt-1">Leave empty for default bot icon. Use a square image (64x64 or larger).</p>
                </div>

                {/* Welcome Message */}
                <div>
                  <label className="block text-xs font-medium text-muted-foreground uppercase tracking-wider mb-2">Welcome Message</label>
                  <Textarea value={welcomeMessage} onChange={e => setWelcomeMessage(e.target.value)} placeholder="Hi! How can I help you today?" rows={2} />
                </div>

                {/* Bot Name */}
                <div>
                  <label className="block text-xs font-medium text-muted-foreground uppercase tracking-wider mb-2">Display Name</label>
                  <Input value={name} onChange={e => setName(e.target.value)} placeholder="Support Bot" />
                </div>

                <Button onClick={handleSave} disabled={saving} className="gap-1.5 shadow-sm">
                  {saving ? <><Loader2 size={14} className="animate-spin" aria-hidden="true" /> Saving...</> : <><Save size={14} aria-hidden="true" /> Save</>}
                </Button>
              </div>

              {/* Live preview */}
              <div>
                <h2 className="text-lg font-semibold text-foreground mb-4">Preview</h2>
                <div className="bg-muted rounded-xl p-6 relative min-h-[280px] lg:min-h-[380px] border border-border">
                  {/* Mock page */}
                  <div className="space-y-3 opacity-20">
                    <div className="h-4 bg-foreground/20 rounded w-3/4" />
                    <div className="h-4 bg-foreground/20 rounded w-1/2" />
                    <div className="h-4 bg-foreground/20 rounded w-2/3" />
                    <div className="h-20 bg-foreground/10 rounded mt-6" />
                    <div className="h-4 bg-foreground/20 rounded w-5/6 mt-4" />
                    <div className="h-4 bg-foreground/20 rounded w-1/3" />
                  </div>

                  {/* Chat widget preview */}
                  <div className={`absolute bottom-4 ${position === 'bottom-right' ? 'right-4' : 'left-4'}`}>
                    <div className="w-[240px] sm:w-[260px] lg:w-[280px] bg-card border border-border rounded-2xl shadow-2xl overflow-hidden mb-3">
                      <div className="px-3 py-2.5 flex items-center gap-2.5" style={{ backgroundColor: primaryColor }}>
                        {avatarUrl ? (
                          <img src={avatarUrl} alt="" className="w-8 h-8 rounded-xl object-cover" />
                        ) : (
                          <div className="w-8 h-8 rounded-xl flex items-center justify-center" style={{ backgroundColor: shouldUseWhiteText(primaryColor) ? 'rgba(255,255,255,0.2)' : 'rgba(0,0,0,0.1)' }}>
                            <Bot size={15} style={{ color: widgetTextColor }} aria-hidden="true" />
                          </div>
                        )}
                        <div>
                          <span className="text-xs font-semibold block" style={{ color: widgetTextColor }}>{name || 'Chatbot'}</span>
                          <span className="text-[10px]" style={{ color: widgetSubTextColor }}>Online</span>
                        </div>
                        <span className="ml-auto text-lg cursor-pointer" style={{ color: widgetSubTextColor }}>&times;</span>
                      </div>
                      <div className="p-3 space-y-2.5 bg-card min-h-[140px]">
                        <div className="flex gap-2">
                          <div className="w-6 h-6 rounded-lg shrink-0 flex items-center justify-center" style={{ backgroundColor: `${primaryColor}15` }}>
                            <Bot size={10} style={{ color: primaryColor }} aria-hidden="true" />
                          </div>
                          <div className="bg-muted rounded-xl rounded-tl-sm px-3 py-2 text-xs text-foreground max-w-[180px]">
                            {welcomeMessage || 'Hi! How can I help you today?'}
                          </div>
                        </div>
                        <div className="flex justify-end">
                          <div className="rounded-xl rounded-tr-sm px-3 py-2 text-xs max-w-[180px]" style={{ backgroundColor: primaryColor, color: widgetTextColor }}>
                            Tell me about pricing
                          </div>
                        </div>
                        <div className="flex gap-2">
                          <div className="w-6 h-6 rounded-lg shrink-0 flex items-center justify-center" style={{ backgroundColor: `${primaryColor}15` }}>
                            <Bot size={10} style={{ color: primaryColor }} aria-hidden="true" />
                          </div>
                          <div className="bg-muted rounded-xl rounded-tl-sm px-3 py-2 text-xs text-foreground max-w-[180px]">
                            We offer Starter, Governance, and Compliance plans...
                          </div>
                        </div>
                      </div>
                      <div className="border-t border-border px-3 py-2.5 flex items-center gap-2">
                        <div className="flex-1 bg-muted rounded-lg px-3 py-2 text-xs text-muted-foreground">Type a message...</div>
                        <div className="w-8 h-8 rounded-lg flex items-center justify-center" style={{ backgroundColor: primaryColor }}>
                          <Send size={12} style={{ color: widgetTextColor }} aria-hidden="true" />
                        </div>
                      </div>
                      <div className="text-center py-1.5 text-[9px] text-muted-foreground">Powered by <span style={{ color: primaryColor }}>Stryda</span></div>
                    </div>
                    <div className={`flex ${position === 'bottom-right' ? 'justify-end' : 'justify-start'}`}>
                      <div className="w-12 h-12 rounded-2xl shadow-lg flex items-center justify-center cursor-pointer transition-transform hover:scale-105" style={{ backgroundColor: primaryColor }}>
                        <MessageSquare size={22} style={{ color: widgetTextColor }} aria-hidden="true" />
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* -- Deploy Tab -- */}
        {activeTab === 'deploy' && (
          <div role="tabpanel" aria-label="Deploy" className="max-w-5xl mx-auto px-4 sm:px-8 py-8 animate-fade-in">
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-8">
              {/* Left: settings + embed */}
              <div className="space-y-6">
                <h2 className="text-lg font-semibold text-foreground">Deployment</h2>

                {/* Active toggle */}
                <Card className="shadow-sm hover:shadow-md transition-shadow">
                  <div className="p-5 flex items-center justify-between">
                    <div>
                      <p className="text-sm font-medium text-foreground">Chatbot Status</p>
                      <p className="text-xs text-muted-foreground mt-0.5">
                        {isActive ? 'Your chatbot is live and responding to visitors' : 'Your chatbot is inactive and won\'t respond'}
                      </p>
                    </div>
                    <button
                      onClick={() => {
                        if (!guardDemo('toggle chatbot status')) return;
                        setIsActive(!isActive);
                      }}
                      className="transition-colors"
                      aria-label={isActive ? 'Deactivate chatbot' : 'Activate chatbot'}
                    >
                      {isActive ? (
                        <ToggleRight size={36} className="text-primary" aria-hidden="true" />
                      ) : (
                        <ToggleLeft size={36} className="text-muted-foreground" aria-hidden="true" />
                      )}
                    </button>
                  </div>
                </Card>

                {/* Embed code */}
                <div>
                  <label className="block text-xs font-medium text-muted-foreground uppercase tracking-wider mb-2">Embed Code</label>
                  <p className="text-xs text-muted-foreground mb-3">
                    Add this snippet to your website's HTML, just before the closing &lt;/body&gt; tag.
                  </p>
                  <div className="relative group">
                    <pre className="bg-muted border border-border rounded-lg p-4 text-xs font-mono text-foreground overflow-x-auto">
{`<script
  src="https://stryda.ai/embed.js"
  data-chatbot-id="${chatbot.embed_id || id}"
></script>`}
                    </pre>
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={handleCopyEmbed}
                      className="absolute top-2 right-2 gap-1 opacity-0 group-hover:opacity-100 transition-opacity"
                    >
                      {copied ? <><Check size={12} aria-hidden="true" /> Copied</> : <><Copy size={12} aria-hidden="true" /> Copy</>}
                    </Button>
                  </div>
                </div>

                {/* All integration methods */}
                <div className="mt-6">
                  <label className="block text-xs font-medium text-muted-foreground uppercase tracking-wider mb-3">More Integration Options</label>
                  <div className="max-h-[400px] overflow-y-auto">
                    <ChatbotDeployPanel chatbotId={id || ''} embedId={chatbot.embed_id || id || ''} />
                  </div>
                </div>

                <Button onClick={handleSave} disabled={saving} className="gap-1.5 mt-4 shadow-sm">
                  {saving ? <><Loader2 size={14} className="animate-spin" aria-hidden="true" /> Saving...</> : <><Save size={14} aria-hidden="true" /> Save</>}
                </Button>
              </div>

              {/* Right: test chat */}
              <div className="flex flex-col">
                <h2 className="text-lg font-semibold text-foreground mb-4">Test Chat</h2>
                <Card className="flex-1 flex flex-col min-h-[300px] lg:min-h-[400px] shadow-sm">
                  {/* Chat header */}
                  <div className="px-4 py-3 border-b border-border flex items-center gap-2">
                    <div className="w-7 h-7 rounded-full bg-primary/10 flex items-center justify-center">
                      <Bot size={14} className="text-primary" aria-hidden="true" />
                    </div>
                    <span className="text-sm font-medium text-foreground">{name || 'Chatbot'}</span>
                    <Badge variant="info" className="ml-auto text-[10px]">Test Mode</Badge>
                  </div>

                  {/* Messages */}
                  <div className="flex-1 overflow-y-auto p-4 space-y-3 max-h-[300px]">
                    {chatMessages.length === 0 && (
                      <div className="text-center py-12">
                        <MessageSquare size={24} className="text-muted-foreground/30 mx-auto mb-3" aria-hidden="true" />
                        <p className="text-xs text-muted-foreground">
                          Send a message to test your chatbot
                        </p>
                      </div>
                    )}
                    {chatMessages.map((msg, i) => {
                      const role = msg.role ?? 'assistant';
                      const content = msg.content ?? '';
                      return (
                        <div key={i} className={`flex ${role === 'user' ? 'justify-end' : 'gap-2'}`}>
                          {role === 'assistant' && (
                            <div className="w-6 h-6 rounded-full bg-primary/10 flex items-center justify-center shrink-0 mt-0.5">
                              <Bot size={10} className="text-primary" aria-hidden="true" />
                            </div>
                          )}
                          <div
                            className={`rounded-lg px-3 py-2 text-sm max-w-[85%] sm:max-w-[80%] ${
                              role === 'user'
                                ? 'bg-primary/15 text-foreground rounded-tr-none'
                                : 'bg-muted text-foreground rounded-tl-none'
                            }`}
                          >
                            <p className="whitespace-pre-wrap break-words">{content}</p>
                          </div>
                        </div>
                      );
                    })}
                    {chatSending && (
                      <div className="flex gap-2">
                        <div className="w-6 h-6 rounded-full bg-primary/10 flex items-center justify-center shrink-0">
                          <Bot size={10} className="text-primary" aria-hidden="true" />
                        </div>
                        <div className="bg-muted rounded-lg rounded-tl-none px-3 py-2">
                          <Loader2 size={14} className="animate-spin text-muted-foreground" aria-hidden="true" />
                        </div>
                      </div>
                    )}
                    <div ref={chatEndRef} />
                  </div>

                  {/* Input */}
                  <div className="border-t border-border p-3 flex items-center gap-2">
                    <Input
                      value={chatInput}
                      onChange={e => setChatInput(e.target.value)}
                      onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); handleTestSend(); } }}
                      placeholder="Type a message..."
                      className="flex-1"
                      disabled={chatSending}
                    />
                    <Button
                      onClick={handleTestSend}
                      disabled={chatSending || !chatInput.trim()}
                      size="sm"
                      className="gap-1"
                      aria-label="Send test message"
                    >
                      <Send size={12} aria-hidden="true" />
                    </Button>
                  </div>
                </Card>
              </div>
            </div>
          </div>
        )}

        {/* ═══════════════════ Governance Tab ═══════════════════ */}
        {activeTab === 'governance' && (
          <div role="tabpanel" aria-label="Governance" className="max-w-3xl mx-auto px-4 sm:px-8 py-8 space-y-5 animate-fade-in">

            {/* ── Governance error banner ── */}
            {governanceError && (
              <div role="alert" className="flex items-center gap-3 rounded-lg border border-destructive/30 bg-destructive/10 px-4 py-3 text-sm text-destructive">
                <AlertTriangle size={14} className="shrink-0" aria-hidden="true" />
                <span className="flex-1">{governanceError}</span>
                <button
                  className="text-xs underline underline-offset-2 hover:no-underline"
                  onClick={() => { setGovernanceError(''); loadGovernanceData(); }}
                  aria-label="Retry loading governance data"
                >
                  Retry
                </button>
              </div>
            )}

            {/* ── Analytics Dashboard ── */}
            <CollapsibleSection title="Analytics Dashboard" icon={BarChart3} defaultOpen>
              {analyticsLoading ? (
                <div className="flex items-center gap-2 py-6 justify-center text-muted-foreground">
                  <Loader2 size={14} className="animate-spin" aria-hidden="true" /> Loading analytics...
                </div>
              ) : analytics ? (
                <div className="space-y-5">
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                    {[
                      { label: 'Conversations', value: analytics.total_conversations },
                      { label: 'Messages', value: analytics.total_messages },
                      { label: 'Avg Rating', value: analytics.avg_rating?.toFixed(1) ?? '--', extra: analytics.avg_rating ? <StarRating rating={Math.round(analytics.avg_rating)} /> : null },
                      { label: 'Active Today', value: analytics.active_today },
                    ].map(s => (
                      <div key={s.label} className="bg-muted rounded-lg p-3 text-center">
                        <p className="text-[11px] text-muted-foreground uppercase tracking-wider">{s.label}</p>
                        <p className="text-xl font-bold text-foreground mt-1">{s.value}</p>
                        {s.extra && <div className="mt-1 flex justify-center">{s.extra}</div>}
                      </div>
                    ))}
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    <div className="bg-muted rounded-lg p-3 flex items-center gap-3">
                      <AlertTriangle size={16} className="text-yellow-500 shrink-0" aria-hidden="true" />
                      <div>
                        <p className="text-[11px] text-muted-foreground uppercase tracking-wider">Moderation Flags</p>
                        <p className="text-lg font-bold text-foreground">{analytics.moderation_flags}</p>
                      </div>
                    </div>
                    <div className="bg-muted rounded-lg p-3 flex items-center gap-3">
                      <PhoneForwarded size={16} className="text-blue-500 shrink-0" aria-hidden="true" />
                      <div>
                        <p className="text-[11px] text-muted-foreground uppercase tracking-wider">Escalations</p>
                        <p className="text-lg font-bold text-foreground">{analytics.escalation_count}</p>
                      </div>
                    </div>
                  </div>

                  {/* Recent Feedback */}
                  <div>
                    <h4 className="text-xs font-semibold text-muted-foreground uppercase tracking-wider mb-2">Recent Feedback</h4>
                    {feedbackLoading ? (
                      <p className="text-xs text-muted-foreground py-3">Loading...</p>
                    ) : feedback.length === 0 ? (
                      <p className="text-xs text-muted-foreground py-3">No feedback yet. Users can rate chatbot responses with thumbs up/down when feedback is enabled.</p>
                    ) : (
                      <div className="space-y-2 max-h-[200px] overflow-y-auto">
                        {feedback.slice(0, 10).map((fb, i) => (
                          <div key={i} className="bg-muted/50 rounded-lg px-3 py-2 flex items-start gap-3">
                            <StarRating rating={fb.rating} />
                            <div className="flex-1 min-w-0">
                              <p className="text-xs text-foreground truncate">{fb.comment || 'No comment'}</p>
                              <p className="text-[10px] text-muted-foreground mt-0.5">{formatDate(fb.created_at)}</p>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              ) : (
                <p className="text-xs text-muted-foreground py-4">No analytics data available.</p>
              )}
            </CollapsibleSection>

            {/* ── Moderation Settings ── */}
            <CollapsibleSection title="Moderation Settings" icon={Shield}>
              <div className="space-y-4 pt-2">
                {/* Enable toggle */}
                <div className="flex items-center justify-between">
                  <div>
                    <p className="text-sm font-medium text-foreground">Enable Content Moderation</p>
                    <p className="text-xs text-muted-foreground">Automatically filter harmful or off-topic messages</p>
                  </div>
                  <button onClick={() => setModerationEnabled(v => !v)} className="transition-colors" aria-label={moderationEnabled ? 'Disable content moderation' : 'Enable content moderation'}>
                    {moderationEnabled
                      ? <ToggleRight size={32} className="text-primary" aria-hidden="true" />
                      : <ToggleLeft size={32} className="text-muted-foreground" aria-hidden="true" />}
                  </button>
                </div>

                {moderationEnabled && (
                  <div className="space-y-4 pl-1 border-l-2 border-primary/20 ml-1 pl-4">
                    {/* Block profanity */}
                    <label className="flex items-center gap-2 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={moderationConfig.block_profanity}
                        onChange={e => setModerationConfig(c => ({ ...c, block_profanity: e.target.checked }))}
                        aria-label="Block profanity"
                        className="rounded border-border text-primary focus:ring-primary"
                      />
                      <span className="text-sm text-foreground">Block Profanity</span>
                    </label>

                    {/* Blocked topics */}
                    <div>
                      <label className="block text-xs font-medium text-muted-foreground uppercase tracking-wider mb-1.5">Blocked Topics</label>
                      <TagInput
                        tags={moderationConfig.block_topics}
                        onChange={topics => setModerationConfig(c => ({ ...c, block_topics: topics }))}
                      />
                    </div>

                    {/* Escalation threshold */}
                    <div>
                      <label className="block text-xs font-medium text-muted-foreground uppercase tracking-wider mb-1.5">
                        Escalation Threshold (violations before auto-escalation)
                      </label>
                      <Input
                        type="number"
                        min={1}
                        value={moderationConfig.escalation_threshold}
                        onChange={e => setModerationConfig(c => ({ ...c, escalation_threshold: parseInt(e.target.value) || 1 }))}
                        className="w-32"
                      />
                    </div>

                    {/* Quality monitoring */}
                    <div className="flex items-center justify-between">
                      <div>
                        <p className="text-sm font-medium text-foreground">Quality Monitoring</p>
                        <p className="text-xs text-muted-foreground">Track response quality metrics</p>
                      </div>
                      <button onClick={() => setModerationConfig(c => ({ ...c, quality_monitoring: !c.quality_monitoring }))} className="transition-colors" aria-label={moderationConfig.quality_monitoring ? 'Disable quality monitoring' : 'Enable quality monitoring'}>
                        {moderationConfig.quality_monitoring
                          ? <ToggleRight size={28} className="text-primary" aria-hidden="true" />
                          : <ToggleLeft size={28} className="text-muted-foreground" aria-hidden="true" />}
                      </button>
                    </div>
                  </div>
                )}

                <Button onClick={handleSaveModeration} disabled={moderationSaving} size="sm" className="gap-1.5">
                  {moderationSaving ? <><Loader2 size={12} className="animate-spin" aria-hidden="true" /> Saving...</> : <><Save size={12} aria-hidden="true" /> Save Moderation</>}
                </Button>
              </div>
            </CollapsibleSection>

            {/* ── Escalation Settings ── */}
            <CollapsibleSection title="Escalation Settings" icon={PhoneForwarded}>
              <div className="space-y-4 pt-2">
                <div className="flex items-center justify-between">
                  <div>
                    <p className="text-sm font-medium text-foreground">Enable Escalation</p>
                    <p className="text-xs text-muted-foreground">Route conversations to human agents when needed</p>
                  </div>
                  <button onClick={() => setEscalationConfig(c => ({ ...c, enabled: !c.enabled }))} className="transition-colors" aria-label={escalationConfig.enabled ? 'Disable escalation' : 'Enable escalation'}>
                    {escalationConfig.enabled
                      ? <ToggleRight size={32} className="text-primary" aria-hidden="true" />
                      : <ToggleLeft size={32} className="text-muted-foreground" aria-hidden="true" />}
                  </button>
                </div>

                {escalationConfig.enabled && (
                  <div className="space-y-4 pl-1 border-l-2 border-primary/20 ml-1 pl-4">
                    <div>
                      <label className="block text-xs font-medium text-muted-foreground uppercase tracking-wider mb-1.5">Escalation Email</label>
                      <Input
                        type="email"
                        value={escalationConfig.email}
                        onChange={e => setEscalationConfig(c => ({ ...c, email: e.target.value }))}
                        placeholder="support@company.com"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-muted-foreground uppercase tracking-wider mb-1.5">Slack Channel (optional)</label>
                      <Input
                        value={escalationConfig.slack_channel}
                        onChange={e => setEscalationConfig(c => ({ ...c, slack_channel: e.target.value }))}
                        placeholder="#support-escalations"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-muted-foreground uppercase tracking-wider mb-1.5">Workflow ID</label>
                      <Input
                        value={escalationConfig.workflow_id}
                        onChange={e => setEscalationConfig(c => ({ ...c, workflow_id: e.target.value }))}
                        placeholder="workflow_abc123"
                      />
                      <p className="text-[11px] text-muted-foreground mt-1">ID of connected workflow to trigger on escalation</p>
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-muted-foreground uppercase tracking-wider mb-1.5">
                        Auto-escalate After N Messages
                      </label>
                      <Input
                        type="number"
                        min={1}
                        value={escalationConfig.auto_escalate_after_messages}
                        onChange={e => setEscalationConfig(c => ({ ...c, auto_escalate_after_messages: parseInt(e.target.value) || 1 }))}
                        className="w-32"
                      />
                    </div>
                  </div>
                )}

                <Button onClick={handleSaveEscalation} disabled={escalationSaving} size="sm" className="gap-1.5">
                  {escalationSaving ? <><Loader2 size={12} className="animate-spin" aria-hidden="true" /> Saving...</> : <><Save size={12} aria-hidden="true" /> Save Escalation</>}
                </Button>
              </div>
            </CollapsibleSection>

            {/* ── Conversation Browser ── */}
            <CollapsibleSection title="Conversation Browser" icon={List}>
              <div className="space-y-3 pt-2">
                {/* Search & filters */}
                <div className="flex gap-2 flex-wrap">
                  <div className="relative flex-1 min-w-[180px]">
                    <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
                    <Input
                      value={convSearch}
                      onChange={e => { setConvSearch(e.target.value); setConvOffset(0); }}
                      placeholder="Search conversations..."
                      className="pl-9"
                      aria-label="Search conversations"
                    />
                  </div>
                  <select
                    value={convStatus}
                    onChange={e => { setConvStatus(e.target.value); setConvOffset(0); }}
                    aria-label="Filter by conversation status"
                    className="px-3 py-2 bg-muted border border-border rounded-lg text-xs text-foreground"
                  >
                    <option value="">All statuses</option>
                    <option value="active">Active</option>
                    <option value="escalated">Escalated</option>
                    <option value="closed">Closed</option>
                  </select>
                  <Button size="sm" variant="outline" onClick={loadConversations} className="gap-1">
                    <Search size={12} aria-hidden="true" /> Search
                  </Button>
                </div>

                {/* List */}
                {convLoading ? (
                  <div className="flex items-center gap-2 py-6 justify-center text-muted-foreground">
                    <Loader2 size={14} className="animate-spin" aria-hidden="true" /> Loading...
                  </div>
                ) : conversations.length === 0 ? (
                  <div className="text-center py-6">
                    <p className="text-xs text-muted-foreground">No conversations found.</p>
                    <p className="text-[10px] text-muted-foreground/60 mt-1">Conversations appear when users chat with your deployed bot. Deploy the chatbot and embed it on your site to start collecting conversations.</p>
                  </div>
                ) : (
                  <div className="space-y-2 max-h-[400px] overflow-y-auto">
                    {conversations.map(conv => (
                      <div key={conv.session_id} className="bg-muted/50 rounded-lg border border-border overflow-hidden">
                        <button
                          onClick={() => setExpandedConv(expandedConv === conv.session_id ? null : conv.session_id)}
                          className="w-full flex items-center gap-3 px-3 py-2.5 text-left hover:bg-accent/30 transition-colors"
                        >
                          {expandedConv === conv.session_id
                            ? <ChevronDown size={14} className="text-muted-foreground shrink-0" aria-hidden="true" />
                            : <ChevronRight size={14} className="text-muted-foreground shrink-0" aria-hidden="true" />}
                          <span className="text-xs font-mono text-foreground truncate max-w-[140px]">{conv.session_id}</span>
                          <Badge variant="secondary" className="text-[10px]">{conv.message_count} msgs</Badge>
                          <Badge
                            variant={conv.status === 'escalated' ? 'destructive' : conv.status === 'active' ? 'success' : 'secondary'}
                            className="text-[10px]"
                          >
                            {conv.status}
                          </Badge>
                          <span className="ml-auto text-[10px] text-muted-foreground whitespace-nowrap">{formatDate(conv.created_at)}</span>
                        </button>
                        {expandedConv === conv.session_id && conv.messages && (
                          <div className="border-t border-border px-4 py-3 space-y-2 max-h-[250px] overflow-y-auto bg-card/50">
                            {conv.messages.map((msg, mi) => {
                              const role = msg.role ?? 'assistant';
                              const content = msg.content ?? '';
                              return (
                                <div key={mi} className={`flex ${role === 'user' ? 'justify-end' : 'gap-2'}`}>
                                  {role !== 'user' && (
                                    <div className="w-5 h-5 rounded-full bg-primary/10 flex items-center justify-center shrink-0 mt-0.5">
                                      <Bot size={8} className="text-primary" aria-hidden="true" />
                                    </div>
                                  )}
                                  <div className={`rounded-lg px-2.5 py-1.5 text-xs max-w-[80%] ${
                                    role === 'user' ? 'bg-primary/15 text-foreground' : 'bg-muted text-foreground'
                                  }`}>
                                    {content}
                                  </div>
                                </div>
                              );
                            })}
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                )}

                {/* Pagination */}
                <div className="flex items-center justify-between pt-1">
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={convOffset === 0}
                    onClick={() => setConvOffset(o => Math.max(0, o - 20))}
                  >
                    Previous
                  </Button>
                  <span className="text-xs text-muted-foreground">
                    Showing {convOffset + 1} - {convOffset + conversations.length}
                  </span>
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={conversations.length < 20}
                    onClick={() => setConvOffset(o => o + 20)}
                  >
                    Next
                  </Button>
                </div>
              </div>
            </CollapsibleSection>

            {/* ── Moderation Logs ── */}
            <CollapsibleSection title="Moderation Logs" icon={Eye}>
              {modLogsLoading ? (
                <div className="flex items-center gap-2 py-6 justify-center text-muted-foreground">
                  <Loader2 size={14} className="animate-spin" aria-hidden="true" /> Loading...
                </div>
              ) : moderationLogs.length === 0 ? (
                <p className="text-xs text-muted-foreground py-4 text-center">No moderation events recorded.</p>
              ) : (
                <div className="overflow-x-auto pt-2">
                  <table className="w-full text-xs" role="table">
                    <thead>
                      <tr className="border-b border-border text-muted-foreground">
                        <th className="text-left py-2 pr-3 font-medium" scope="col"><Clock size={11} className="inline mr-1" aria-hidden="true" />Time</th>
                        <th className="text-left py-2 pr-3 font-medium" scope="col">Direction</th>
                        <th className="text-left py-2 pr-3 font-medium" scope="col">Violation</th>
                        <th className="text-left py-2 pr-3 font-medium" scope="col">Action</th>
                        <th className="text-left py-2 font-medium" scope="col">Message</th>
                      </tr>
                    </thead>
                    <tbody>
                      {moderationLogs.slice(0, 50).map((log, i) => (
                        <tr key={i} className="border-b border-border/50 hover:bg-accent/20 transition-colors">
                          <td className="py-2 pr-3 text-muted-foreground whitespace-nowrap">{formatDate(log.created_at)}</td>
                          <td className="py-2 pr-3">
                            <Badge variant={log.direction === 'in' ? 'info' : 'secondary'} className="text-[10px]">
                              {log.direction}
                            </Badge>
                          </td>
                          <td className="py-2 pr-3 text-foreground font-medium">{log.violation_type}</td>
                          <td className="py-2 pr-3 text-foreground">{log.action_taken}</td>
                          <td className="py-2 text-muted-foreground max-w-[200px] truncate">{log.message_text}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </CollapsibleSection>

            {/* ── Export ── */}
            <Card className="shadow-sm">
              <div className="p-5 flex items-center justify-between">
                <div>
                  <p className="text-sm font-semibold text-foreground flex items-center gap-2">
                    <FileDown size={16} className="text-primary" aria-hidden="true" /> Export Chatbot
                  </p>
                  <p className="text-xs text-muted-foreground mt-0.5">Download complete chatbot configuration as JSON</p>
                </div>
                <Button onClick={handleExport} disabled={exporting} size="sm" variant="outline" className="gap-1.5">
                  {exporting ? <><Loader2 size={12} className="animate-spin" aria-hidden="true" /> Exporting...</> : <><FileDown size={12} aria-hidden="true" /> Export JSON</>}
                </Button>
              </div>
            </Card>

          </div>
        )}
      </div>
    </div>
  );
}
