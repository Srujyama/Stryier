import { useEffect, useState, useRef } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import {
  ArrowLeft, Save, Loader2, Settings, BookOpen, Palette, Rocket,
  Copy, Check, Send, Bot, ToggleLeft, ToggleRight, MessageSquare,
} from 'lucide-react';
import { guardDemo } from '../lib/demoGuard';
import { auth } from '../lib/firebase';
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

const backendUrl = import.meta.env.VITE_BACKEND_URL || 'https://stryda.ai';

async function apiFetch<T>(path: string, options: RequestInit = {}): Promise<T> {
  const token = await auth.currentUser?.getIdToken();
  if (!token) throw new Error('Not authenticated');
  const res = await fetch(`${backendUrl}${path}`, {
    ...options,
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
      ...(options.headers ?? {}),
    },
  });
  if (!res.ok) {
    const body = await res.text();
    throw new Error(body || `Request failed (${res.status})`);
  }
  return res.json();
}

const MODELS = [
  { value: 'claude-sonnet-4-20250514', label: 'Claude Sonnet 4' },
  { value: 'gpt-4o', label: 'GPT-4o' },
  { value: 'gpt-4o-mini', label: 'GPT-4o Mini' },
  { value: 'claude-haiku-3-20250722', label: 'Claude Haiku 3' },
];

type Tab = 'setup' | 'knowledge' | 'appearance' | 'deploy';

const TABS: { key: Tab; label: string; icon: typeof Settings }[] = [
  { key: 'setup', label: 'Setup', icon: Settings },
  { key: 'knowledge', label: 'Knowledge', icon: BookOpen },
  { key: 'appearance', label: 'Appearance', icon: Palette },
  { key: 'deploy', label: 'Deploy', icon: Rocket },
];

/** Returns true if white text should be used on the given hex color. */
function shouldUseWhiteText(hexColor: string): boolean {
  const hex = hexColor.replace('#', '');
  const r = parseInt(hex.substring(0, 2), 16);
  const g = parseInt(hex.substring(2, 4), 16);
  const b = parseInt(hex.substring(4, 6), 16);
  // Relative luminance (sRGB)
  const luminance = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
  return luminance < 0.55;
}

export default function ChatbotEditorPage() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();

  const [chatbot, setChatbot] = useState<Chatbot | null>(null);
  const [loading, setLoading] = useState(true);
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

  const showToast = (type: 'success' | 'error', message: string) => {
    setToast({ type, message });
    setTimeout(() => setToast(null), 3000);
  };

  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!id) return;
    setLoading(true);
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
        showToast('error', `Failed to load chatbot: ${(e as Error).message}`);
        setTimeout(() => navigate('/chatbots'), 2000);
      })
      .finally(() => setLoading(false));
  }, [id]);

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [chatMessages]);

  const handleSave = async () => {
    if (!guardDemo('save chatbots')) return;
    if (!id) return;
    setSaving(true);
    try {
      const updated = await apiFetch<Chatbot>(`/api/chatbots/${id}`, {
        method: 'PUT',
        body: JSON.stringify({
          name,
          instructions,
          model,
          welcome_message: welcomeMessage,
          knowledge,
          primary_color: primaryColor,
          position,
          avatar_url: avatarUrl,
          is_active: isActive,
        }),
      });
      setChatbot(updated);
      showToast('success', 'Chatbot saved');
    } catch (e) {
      showToast('error', `Save failed: ${(e as Error).message}`);
    } finally {
      setSaving(false);
    }
  };

  const handleTestSend = async () => {
    if (!guardDemo('test chatbots')) return;
    if (!chatInput.trim() || chatSending || !id) return;
    const userMsg: ChatMessage = { role: 'user', content: chatInput.trim() };
    setChatMessages(prev => [...prev, userMsg]);
    setChatInput('');
    setChatSending(true);
    try {
      const res = await apiFetch<{ response: string }>(`/api/chatbots/${id}/test`, {
        method: 'POST',
        body: JSON.stringify({ message: userMsg.content }),
      });
      setChatMessages(prev => [...prev, { role: 'assistant', content: res.response }]);
    } catch (e) {
      setChatMessages(prev => [...prev, { role: 'assistant', content: `Error: ${(e as Error).message}` }]);
    } finally {
      setChatSending(false);
    }
  };

  const handleCopyEmbed = () => {
    const embedCode = `<script src="https://stryda.ai/embed.js" data-chatbot-id="${chatbot?.embed_id || id}"></script>`;
    navigator.clipboard.writeText(embedCode);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const widgetTextColor = shouldUseWhiteText(primaryColor) ? '#ffffff' : '#1a1a1a';
  const widgetSubTextColor = shouldUseWhiteText(primaryColor) ? 'rgba(255,255,255,0.6)' : 'rgba(0,0,0,0.5)';

  if (loading || !chatbot) {
    return (
      <div className="flex items-center justify-center h-screen bg-background">
        <div className="flex flex-col items-center gap-4">
          <Loader2 size={24} className="animate-spin text-muted-foreground" />
          <p className="text-sm text-muted-foreground">Loading chatbot...</p>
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
        >
          <ArrowLeft size={18} />
        </button>

        <div className="w-8 h-8 rounded-lg bg-primary/10 flex items-center justify-center">
          <Bot size={16} className="text-primary" />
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
          }`}>
            {toast.type === 'error' ? '!' : <Check size={12} />}
            {toast.message}
          </div>
        )}

        <Badge variant={isActive ? 'success' : 'secondary'}>
          {isActive ? 'Active' : 'Inactive'}
        </Badge>
      </div>

      {/* Tab bar */}
      <div className="bg-card border-b border-border px-6 flex gap-1 shrink-0">
        {TABS.map(tab => {
          const Icon = tab.icon;
          return (
            <button
              key={tab.key}
              onClick={() => setActiveTab(tab.key)}
              className={`flex items-center gap-1.5 px-4 py-3 text-xs font-medium border-b-2 transition-colors ${
                activeTab === tab.key
                  ? 'border-primary text-primary'
                  : 'border-transparent text-muted-foreground hover:text-foreground'
              }`}
            >
              <Icon size={13} />
              {tab.label}
            </button>
          );
        })}
      </div>

      {/* Content */}
      <div className="flex-1 overflow-y-auto bg-background max-h-[calc(100vh-120px)]">
        {/* -- Setup Tab -- */}
        {activeTab === 'setup' && (
          <div className="max-w-2xl mx-auto px-4 sm:px-8 py-8 space-y-6 animate-fade-in">
            <div>
              <label className="block text-xs font-medium text-muted-foreground uppercase tracking-wider mb-2">Name</label>
              <Input value={name} onChange={e => setName(e.target.value)} placeholder="My Chatbot" />
            </div>

            <div>
              <label className="block text-xs font-medium text-muted-foreground uppercase tracking-wider mb-2">Instructions</label>
              <p className="text-xs text-muted-foreground mb-2">Define your chatbot's persona, behavior, and rules</p>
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
              {saving ? <><Loader2 size={14} className="animate-spin" /> Saving...</> : <><Save size={14} /> Save</>}
            </Button>
          </div>
        )}

        {/* -- Knowledge Tab -- */}
        {activeTab === 'knowledge' && (
          <div className="max-w-2xl mx-auto px-4 sm:px-8 py-8 space-y-6 animate-fade-in">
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

            <Button onClick={handleSave} disabled={saving} className="gap-1.5 shadow-sm">
              {saving ? <><Loader2 size={14} className="animate-spin" /> Saving...</> : <><Save size={14} /> Save</>}
            </Button>
          </div>
        )}

        {/* -- Appearance Tab -- */}
        {activeTab === 'appearance' && (
          <div className="max-w-5xl mx-auto p-8 animate-fade-in">
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-8">
              {/* Settings */}
              <div className="space-y-6">
                <h2 className="text-lg font-semibold text-foreground">Widget Appearance</h2>

                {/* Color */}
                <div>
                  <label className="block text-xs font-medium text-muted-foreground uppercase tracking-wider mb-2">Brand Color</label>
                  <div className="flex items-center gap-3">
                    <input type="color" value={primaryColor} onChange={e => setPrimaryColor(e.target.value)} className="w-10 h-10 rounded-lg border border-border cursor-pointer bg-transparent" />
                    <Input value={primaryColor} onChange={e => setPrimaryColor(e.target.value)} placeholder="#7c3aed" className="w-32 font-mono text-sm" />
                  </div>
                  <div className="flex gap-2 mt-3">
                    {['#7c3aed', '#2563eb', '#059669', '#dc2626', '#d97706', '#0891b2', '#ec4899', '#000000'].map(c => (
                      <button
                        key={c}
                        onClick={() => setPrimaryColor(c)}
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
                  <div className="grid grid-cols-2 gap-2">
                    {(['bottom-right', 'bottom-left'] as const).map(pos => (
                      <button
                        key={pos}
                        onClick={() => setPosition(pos)}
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
                  {saving ? <><Loader2 size={14} className="animate-spin" /> Saving...</> : <><Save size={14} /> Save</>}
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
                            <Bot size={15} style={{ color: widgetTextColor }} />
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
                            <Bot size={10} style={{ color: primaryColor }} />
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
                            <Bot size={10} style={{ color: primaryColor }} />
                          </div>
                          <div className="bg-muted rounded-xl rounded-tl-sm px-3 py-2 text-xs text-foreground max-w-[180px]">
                            We offer Free, Pro, and Enterprise plans...
                          </div>
                        </div>
                      </div>
                      <div className="border-t border-border px-3 py-2.5 flex items-center gap-2">
                        <div className="flex-1 bg-muted rounded-lg px-3 py-2 text-xs text-muted-foreground">Type a message...</div>
                        <div className="w-8 h-8 rounded-lg flex items-center justify-center" style={{ backgroundColor: primaryColor }}>
                          <Send size={12} style={{ color: widgetTextColor }} />
                        </div>
                      </div>
                      <div className="text-center py-1.5 text-[9px] text-muted-foreground">Powered by <span style={{ color: primaryColor }}>Stryda</span></div>
                    </div>
                    <div className={`flex ${position === 'bottom-right' ? 'justify-end' : 'justify-start'}`}>
                      <div className="w-12 h-12 rounded-2xl shadow-lg flex items-center justify-center cursor-pointer transition-transform hover:scale-105" style={{ backgroundColor: primaryColor }}>
                        <MessageSquare size={22} style={{ color: widgetTextColor }} />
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
          <div className="max-w-5xl mx-auto px-4 sm:px-8 py-8 animate-fade-in">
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
                    >
                      {isActive ? (
                        <ToggleRight size={36} className="text-primary" />
                      ) : (
                        <ToggleLeft size={36} className="text-muted-foreground" />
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
                      {copied ? <><Check size={12} /> Copied</> : <><Copy size={12} /> Copy</>}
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
                  {saving ? <><Loader2 size={14} className="animate-spin" /> Saving...</> : <><Save size={14} /> Save</>}
                </Button>
              </div>

              {/* Right: test chat */}
              <div className="flex flex-col">
                <h2 className="text-lg font-semibold text-foreground mb-4">Test Chat</h2>
                <Card className="flex-1 flex flex-col min-h-[300px] lg:min-h-[400px] shadow-sm">
                  {/* Chat header */}
                  <div className="px-4 py-3 border-b border-border flex items-center gap-2">
                    <div className="w-7 h-7 rounded-full bg-primary/10 flex items-center justify-center">
                      <Bot size={14} className="text-primary" />
                    </div>
                    <span className="text-sm font-medium text-foreground">{name || 'Chatbot'}</span>
                    <Badge variant="info" className="ml-auto text-[10px]">Test Mode</Badge>
                  </div>

                  {/* Messages */}
                  <div className="flex-1 overflow-y-auto p-4 space-y-3 max-h-[300px]">
                    {chatMessages.length === 0 && (
                      <div className="text-center py-12">
                        <MessageSquare size={24} className="text-muted-foreground/30 mx-auto mb-3" />
                        <p className="text-xs text-muted-foreground">
                          Send a message to test your chatbot
                        </p>
                      </div>
                    )}
                    {chatMessages.map((msg, i) => (
                      <div key={i} className={`flex ${msg.role === 'user' ? 'justify-end' : 'gap-2'}`}>
                        {msg.role === 'assistant' && (
                          <div className="w-6 h-6 rounded-full bg-primary/10 flex items-center justify-center shrink-0 mt-0.5">
                            <Bot size={10} className="text-primary" />
                          </div>
                        )}
                        <div
                          className={`rounded-lg px-3 py-2 text-sm max-w-[85%] sm:max-w-[80%] ${
                            msg.role === 'user'
                              ? 'bg-primary/15 text-foreground rounded-tr-none'
                              : 'bg-muted text-foreground rounded-tl-none'
                          }`}
                        >
                          <p className="whitespace-pre-wrap break-words">{msg.content}</p>
                        </div>
                      </div>
                    ))}
                    {chatSending && (
                      <div className="flex gap-2">
                        <div className="w-6 h-6 rounded-full bg-primary/10 flex items-center justify-center shrink-0">
                          <Bot size={10} className="text-primary" />
                        </div>
                        <div className="bg-muted rounded-lg rounded-tl-none px-3 py-2">
                          <Loader2 size={14} className="animate-spin text-muted-foreground" />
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
                    >
                      <Send size={12} />
                    </Button>
                  </div>
                </Card>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
