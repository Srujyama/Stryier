import {
  GitBranch, Shield, DollarSign, Check, Bot, Zap, ArrowRight,
  Database, Brain, Globe, Clock, Bell, Key, Plug, LayoutTemplate,
  Activity, Eye, Lock, MessageSquare, Webhook, BarChart3,
} from 'lucide-react';
import { Link } from 'react-router-dom';
import LandingNav from './LandingNav';
import Footer from '../../components/common/Footer';

function FeatureCard({ icon: Icon, title, desc, color }: {
  icon: typeof Bot; title: string; desc: string; color: string;
}) {
  return (
    <div className="bg-white/[0.02] border border-white/[0.06] rounded-2xl p-6 hover:border-white/[0.12] transition-colors duration-500">
      <div className={`w-10 h-10 rounded-xl flex items-center justify-center mb-4 ${color}`}>
        <Icon size={18} />
      </div>
      <h3 className="text-base font-semibold text-white mb-2">{title}</h3>
      <p className="text-sm text-zinc-500 leading-relaxed" style={{ fontWeight: 300 }}>{desc}</p>
    </div>
  );
}

export default function FeaturesPage() {
  return (
    <div className="min-h-screen bg-[#050508] text-zinc-200">
      <LandingNav />

      {/* ─── Hero ─── */}
      <section className="pt-20 pb-16 text-center max-w-4xl mx-auto px-6">
        <p className="text-xs text-violet-400 uppercase tracking-[0.25em] font-medium mb-4">Features</p>
        <h1 className="text-4xl md:text-5xl font-bold tracking-tight mb-6 text-white">
          Everything your AI agents need. <span className="text-zinc-500">Nothing they don't.</span>
        </h1>
        <p className="text-xl text-zinc-500 max-w-2xl mx-auto" style={{ fontWeight: 300 }}>
          Five core systems, dozens of capabilities, one canvas. Build what they do. Control what they decide. Limit what they spend.
        </p>
      </section>

      {/* ═══════════════════════════════════════════════════════════
          PILLAR 1 — Visual Workflow Builder
          ═══════════════════════════════════════════════════════════ */}
      <section className="py-24 px-6">
        <div className="max-w-6xl mx-auto grid grid-cols-1 lg:grid-cols-2 gap-16 items-center">
          <div>
            <span className="text-xs text-zinc-600 font-mono tracking-wider">01</span>
            <div className="w-12 h-12 bg-blue-500/10 text-blue-400 border border-blue-500/20 rounded-xl flex items-center justify-center my-5"><GitBranch size={22} /></div>
            <h2 className="text-3xl font-bold mb-4 text-white">Visual Workflow Builder</h2>
            <p className="text-zinc-400 mb-6 leading-relaxed" style={{ fontWeight: 300 }}>
              Drag nodes onto a canvas. Connect them with edges. Each node is a step — an AI call, a webhook,
              a condition branch, an approval gate. Your entire agent workflow becomes a visual graph you can
              understand at a glance. No code required. Deploy in minutes.
            </p>
            <ul className="space-y-3 mb-8">
              {[
                '10+ node types: trigger, AI action, AI decision, AI transform, condition, output, webhook, delay, and more',
                'Choose Claude or GPT per node — see cost estimates before you run',
                'Drag-and-drop from a categorized palette onto the canvas',
                'Snap-to-grid alignment and minimap for large workflows',
                'Webhook triggers, cron schedules, API calls, or manual runs',
                'Real-time save indicator — never lose work',
              ].map(f => (
                <li key={f} className="flex items-start gap-2.5 text-sm text-zinc-400"><Check size={16} className="text-emerald-400 shrink-0 mt-0.5" />{f}</li>
              ))}
            </ul>
          </div>
          <div className="bg-white/[0.02] border border-white/[0.06] rounded-2xl p-8">
            <p className="text-[10px] text-zinc-600 uppercase tracking-widest font-semibold mb-5">Example workflow</p>
            <div className="space-y-4">
              {[
                { icon: Zap, label: 'Webhook received', sub: 'Trigger', color: 'bg-amber-500/10 border-amber-500/20 text-amber-400' },
                { icon: Bot, label: 'Claude classifies intent', sub: 'AI Decision', color: 'bg-blue-500/10 border-blue-500/20 text-blue-400' },
                { icon: GitBranch, label: 'Route by urgency', sub: 'Condition', color: 'bg-violet-500/10 border-violet-500/20 text-violet-400' },
                { icon: Shield, label: 'Human reviews draft', sub: 'Approval Gate', color: 'bg-amber-500/10 border-amber-500/20 text-amber-400' },
                { icon: ArrowRight, label: 'Send response', sub: 'Output', color: 'bg-emerald-500/10 border-emerald-500/20 text-emerald-400' },
              ].map((n, i) => (
                <div key={i}>
                  {i > 0 && <div className="w-px h-3 bg-white/10 mx-auto mb-4" />}
                  <div className={`flex items-center gap-3 px-4 py-3 rounded-xl border ${n.color}`}>
                    <n.icon size={16} />
                    <div>
                      <span className="text-sm font-semibold block">{n.label}</span>
                      <span className="text-[10px] opacity-50">{n.sub}</span>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* Node types grid */}
        <div className="max-w-6xl mx-auto mt-16">
          <p className="text-xs text-zinc-600 uppercase tracking-widest font-semibold mb-6">All node types</p>
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
            {[
              { icon: Zap, label: 'Trigger', desc: 'Starts execution', color: 'text-amber-400 bg-amber-500/10' },
              { icon: Bot, label: 'AI Action', desc: 'LLM processes data', color: 'text-indigo-400 bg-indigo-500/10' },
              { icon: GitBranch, label: 'AI Decision', desc: 'LLM classifies/routes', color: 'text-purple-400 bg-purple-500/10' },
              { icon: MessageSquare, label: 'AI Transform', desc: 'LLM reformats data', color: 'text-cyan-400 bg-cyan-500/10' },
              { icon: GitBranch, label: 'Condition', desc: 'Branch on value', color: 'text-orange-400 bg-orange-500/10' },
              { icon: ArrowRight, label: 'Output', desc: 'End or send result', color: 'text-emerald-400 bg-emerald-500/10' },
              { icon: Globe, label: 'Webhook', desc: 'Call external API', color: 'text-blue-400 bg-blue-500/10' },
              { icon: Clock, label: 'Delay', desc: 'Wait before next step', color: 'text-zinc-400 bg-zinc-500/10' },
            ].map(n => (
              <div key={n.label} className="bg-white/[0.02] border border-white/[0.06] rounded-xl p-4 flex items-center gap-3">
                <div className={`w-9 h-9 rounded-lg flex items-center justify-center shrink-0 ${n.color}`}>
                  <n.icon size={15} />
                </div>
                <div>
                  <p className="text-sm font-semibold text-white">{n.label}</p>
                  <p className="text-[10px] text-zinc-600">{n.desc}</p>
                </div>
              </div>
            ))}
          </div>
        </div>
      </section>

      <div className="max-w-4xl mx-auto h-px bg-gradient-to-r from-transparent via-violet-500/30 to-transparent" />

      {/* ═══════════════════════════════════════════════════════════
          PILLAR 2 — Human-in-the-Loop
          ═══════════════════════════════════════════════════════════ */}
      <section className="py-24 px-6" style={{ background: 'linear-gradient(180deg, rgba(124,58,237,0.03) 0%, transparent 100%)' }}>
        <div className="max-w-6xl mx-auto grid grid-cols-1 lg:grid-cols-2 gap-16 items-center">
          <div className="order-2 lg:order-1 bg-white/[0.02] border border-white/[0.06] rounded-2xl p-8">
            <div className="bg-violet-500/10 border border-violet-500/20 rounded-xl p-5 mb-6">
              <div className="flex items-center gap-2 mb-3"><Shield size={16} className="text-violet-400" /><span className="text-sm font-bold text-violet-300">Approval Required</span></div>
              <p className="text-sm text-zinc-400 mb-2" style={{ fontWeight: 300 }}>Your agent wants to process a <span className="text-white font-medium">$289 refund</span> for Acme Corp.</p>
              <p className="text-xs text-zinc-600 mb-4">Product defect reported within warranty period. Agent confidence: 94%</p>
              <div className="bg-white/[0.03] rounded-lg p-3 mb-4 text-xs text-zinc-500 font-mono leading-relaxed">
                <p className="text-zinc-600 mb-1">Context:</p>
                <p>Customer: sarah@acme.com</p>
                <p>Order #4821 · $289.00 · Warranty valid</p>
                <p>AI recommendation: Full refund</p>
                <p>Run cost so far: $0.03</p>
              </div>
              <div className="flex gap-3">
                <div className="flex-1 bg-emerald-600 text-white text-center py-2.5 rounded-lg text-sm font-semibold">Approve</div>
                <div className="flex-1 bg-white/[0.06] text-zinc-300 border border-white/10 text-center py-2.5 rounded-lg text-sm font-semibold">Reject</div>
              </div>
            </div>
            <div className="flex items-center gap-3 text-[10px] text-zinc-600">
              <span className="flex items-center gap-1"><Clock size={10} /> Auto-rejects in 24h</span>
              <span className="text-zinc-800">·</span>
              <span className="flex items-center gap-1"><Bell size={10} /> Slack + Email sent</span>
            </div>
          </div>
          <div className="order-1 lg:order-2">
            <span className="text-xs text-zinc-600 font-mono tracking-wider">02</span>
            <div className="w-12 h-12 bg-violet-500/10 text-violet-400 border border-violet-500/20 rounded-xl flex items-center justify-center my-5"><Shield size={22} /></div>
            <h2 className="text-3xl font-bold mb-4 text-white">Human-in-the-Loop</h2>
            <p className="text-zinc-400 mb-6 leading-relaxed" style={{ fontWeight: 300 }}>
              Toggle approval on any node. The agent serializes its full state to the database, sends you
              the complete context, and waits. Could be 5 minutes or 5 days. When you respond, it picks up
              exactly where it left off. Idempotent — two simultaneous approvals won't double-fire.
            </p>
            <ul className="space-y-3">
              {[
                'One-click toggle on any workflow step',
                'Full execution context shown to the reviewer — AI outputs, costs, token counts',
                'Notify via in-app notifications, Slack webhook, or email',
                'Configurable timeout: auto-approve, auto-reject, or auto-skip after N minutes',
                'Concurrent-safe: if two people approve simultaneously, the workflow resumes exactly once',
                'State serialized to DB — server restarts do not lose paused workflows',
                'Same mechanism powers the cost cap (budget exceeded = approval request)',
              ].map(f => (
                <li key={f} className="flex items-start gap-2.5 text-sm text-zinc-400"><Check size={16} className="text-emerald-400 shrink-0 mt-0.5" />{f}</li>
              ))}
            </ul>
          </div>
        </div>
      </section>

      <div className="max-w-4xl mx-auto h-px bg-gradient-to-r from-transparent via-emerald-500/30 to-transparent" />

      {/* ═══════════════════════════════════════════════════════════
          PILLAR 3 — Cost Control
          ═══════════════════════════════════════════════════════════ */}
      <section className="py-24 px-6">
        <div className="max-w-6xl mx-auto grid grid-cols-1 lg:grid-cols-2 gap-16 items-center">
          <div>
            <span className="text-xs text-zinc-600 font-mono tracking-wider">03</span>
            <div className="w-12 h-12 bg-emerald-500/10 text-emerald-400 border border-emerald-500/20 rounded-xl flex items-center justify-center my-5"><DollarSign size={22} /></div>
            <h2 className="text-3xl font-bold mb-4 text-white">Cost Control</h2>
            <p className="text-zinc-400 mb-6 leading-relaxed" style={{ fontWeight: 300 }}>
              Three layers of budget enforcement. Per-run limits catch runaway workflows. Daily limits cap
              aggregate spend. Monthly limits protect your bottom line. When any limit is hit, the workflow
              pauses and asks a human — using the same pause/resume engine as HITL approvals.
            </p>
            <ul className="space-y-3">
              {[
                'Live cost meter on the canvas — see estimated cost per node as you build',
                'Per-run budget caps that auto-pause workflows mid-execution',
                'Daily spend limits across all workflows',
                'Monthly global budget with configurable alert thresholds',
                'Breakdown by workflow, AI model, and day in the cost dashboard',
                'BYOK (Bring Your Own Key) — use your own Anthropic or OpenAI keys',
                'Keys encrypted at rest with Fernet. Never stored in plaintext.',
              ].map(f => (
                <li key={f} className="flex items-start gap-2.5 text-sm text-zinc-400"><Check size={16} className="text-emerald-400 shrink-0 mt-0.5" />{f}</li>
              ))}
            </ul>
          </div>
          <div className="bg-white/[0.02] border border-white/[0.06] rounded-2xl p-8">
            <p className="text-[10px] text-zinc-600 uppercase tracking-widest font-semibold mb-5">Cost dashboard preview</p>
            <p className="text-sm text-zinc-500 mb-1">This month's spend</p>
            <p className="text-3xl font-bold text-white mb-1">$47.23</p>
            <p className="text-sm text-zinc-600 mb-4">of $100.00 budget</p>
            <div className="h-2 bg-zinc-800 rounded-full mb-6"><div className="h-full w-[47%] bg-gradient-to-r from-emerald-500 to-teal-500 rounded-full" /></div>
            <p className="text-[10px] text-zinc-600 uppercase tracking-widest font-semibold mb-3">By workflow</p>
            {[
              { name: 'Customer Refund Agent', cost: '$28.41', runs: '142 runs' },
              { name: 'Content Moderation', cost: '$12.87', runs: '89 runs' },
              { name: 'Lead Qualification', cost: '$5.95', runs: '34 runs' },
            ].map(w => (
              <div key={w.name} className="flex items-center justify-between py-2.5 border-t border-white/5">
                <div><p className="text-sm font-medium text-zinc-200">{w.name}</p><p className="text-xs text-zinc-600">{w.runs}</p></div>
                <span className="text-sm font-mono text-zinc-400">{w.cost}</span>
              </div>
            ))}
            <div className="mt-4 pt-4 border-t border-white/5">
              <p className="text-[10px] text-zinc-600 uppercase tracking-widest font-semibold mb-3">By model</p>
              <div className="flex items-center justify-between py-1.5">
                <span className="text-xs text-zinc-400">Claude Sonnet 4</span>
                <span className="text-xs font-mono text-zinc-500">$34.12</span>
              </div>
              <div className="flex items-center justify-between py-1.5">
                <span className="text-xs text-zinc-400">Claude Haiku</span>
                <span className="text-xs font-mono text-zinc-500">$13.11</span>
              </div>
            </div>
          </div>
        </div>
      </section>

      <div className="max-w-4xl mx-auto h-px bg-gradient-to-r from-transparent via-blue-500/30 to-transparent" />

      {/* ═══════════════════════════════════════════════════════════
          PILLAR 4 — Agent Memory
          ═══════════════════════════════════════════════════════════ */}
      <section className="py-24 px-6" style={{ background: 'linear-gradient(180deg, rgba(59,130,246,0.03) 0%, transparent 100%)' }}>
        <div className="max-w-6xl mx-auto grid grid-cols-1 lg:grid-cols-2 gap-16 items-center">
          <div className="order-2 lg:order-1 bg-white/[0.02] border border-white/[0.06] rounded-2xl p-8">
            <p className="text-[10px] text-zinc-600 uppercase tracking-widest font-semibold mb-5">Memory entries</p>
            {[
              { type: 'user', badge: 'bg-blue-500/10 text-blue-400', text: 'Acme Corp prefers email over Slack for refund notifications.', tag: 'customer-pref' },
              { type: 'agent', badge: 'bg-violet-500/10 text-violet-400', text: 'Support tickets from *.edu are 3x more likely to be feature requests.', tag: 'pattern' },
              { type: 'system', badge: 'bg-emerald-500/10 text-emerald-400', text: 'Claude Haiku is 23% faster than Sonnet for classification with no accuracy loss.', tag: 'performance' },
            ].map((m, i) => (
              <div key={i} className="py-3 border-t border-white/5 first:border-0">
                <div className="flex items-center gap-2 mb-1.5">
                  <span className={`text-[10px] font-semibold px-2 py-0.5 rounded-full capitalize ${m.badge}`}>{m.type}</span>
                  <span className="text-[10px] text-zinc-700 font-mono">#{m.tag}</span>
                </div>
                <p className="text-sm text-zinc-400" style={{ fontWeight: 300 }}>{m.text}</p>
              </div>
            ))}
          </div>
          <div className="order-1 lg:order-2">
            <span className="text-xs text-zinc-600 font-mono tracking-wider">04</span>
            <div className="w-12 h-12 bg-blue-500/10 text-blue-400 border border-blue-500/20 rounded-xl flex items-center justify-center my-5"><Database size={22} /></div>
            <h2 className="text-3xl font-bold mb-4 text-white">Agent Memory</h2>
            <p className="text-zinc-400 mb-6 leading-relaxed" style={{ fontWeight: 300 }}>
              Your agents remember. Customer preferences, learned patterns, past decisions — all stored,
              tagged, and automatically recalled in future workflow runs. Three memory types work together
              to give your agents persistent, growing intelligence.
            </p>
            <ul className="space-y-3">
              {[
                'User memories — facts you tell the agent (customer preferences, business rules)',
                'Agent memories — patterns the agent discovers during execution',
                'System memories — performance insights and optimization data',
                'Tag-based organization with full-text search',
                'Filter by type, workflow, or keyword',
                'Relevance scoring for automatic context injection',
                'Manual creation, editing, and deletion via the Memory page',
              ].map(f => (
                <li key={f} className="flex items-start gap-2.5 text-sm text-zinc-400"><Check size={16} className="text-emerald-400 shrink-0 mt-0.5" />{f}</li>
              ))}
            </ul>
          </div>
        </div>
      </section>

      <div className="max-w-4xl mx-auto h-px bg-gradient-to-r from-transparent via-purple-500/30 to-transparent" />

      {/* ═══════════════════════════════════════════════════════════
          PILLAR 5 — Company Brain
          ═══════════════════════════════════════════════════════════ */}
      <section className="py-24 px-6">
        <div className="max-w-6xl mx-auto grid grid-cols-1 lg:grid-cols-2 gap-16 items-center">
          <div>
            <span className="text-xs text-zinc-600 font-mono tracking-wider">05</span>
            <div className="w-12 h-12 bg-purple-500/10 text-purple-400 border border-purple-500/20 rounded-xl flex items-center justify-center my-5"><Brain size={22} /></div>
            <h2 className="text-3xl font-bold mb-4 text-white">Company Brain</h2>
            <p className="text-zinc-400 mb-6 leading-relaxed" style={{ fontWeight: 300 }}>
              Your agents search your documentation, knowledge base, and company policies before they act.
              RAG-powered retrieval ensures agents always have the right context. No hallucination. No guessing.
              Your institutional knowledge becomes your agents' foundation.
            </p>
            <ul className="space-y-3">
              {[
                'Upload documents, PDFs, and knowledge base articles',
                'Automatic chunking and embedding for retrieval',
                'RAG-powered context injection into every AI node',
                'Policy enforcement — agents check rules before acting',
                'Versioned knowledge base with update tracking',
                'Per-workflow knowledge scope (only relevant docs)',
              ].map(f => (
                <li key={f} className="flex items-start gap-2.5 text-sm text-zinc-400"><Check size={16} className="text-emerald-400 shrink-0 mt-0.5" />{f}</li>
              ))}
            </ul>
          </div>
          <div className="bg-white/[0.02] border border-white/[0.06] rounded-2xl p-8">
            <p className="text-[10px] text-zinc-600 uppercase tracking-widest font-semibold mb-5">How it works</p>
            <div className="space-y-4">
              {[
                { step: '1', title: 'Upload', desc: 'Add your docs, FAQs, policies, and SOPs to the knowledge base.' },
                { step: '2', title: 'Index', desc: 'Stryda chunks, embeds, and indexes your content automatically.' },
                { step: '3', title: 'Retrieve', desc: 'When a workflow runs, relevant context is injected into the AI prompt.' },
                { step: '4', title: 'Act', desc: 'The agent responds with grounded, accurate information — not hallucinations.' },
              ].map(s => (
                <div key={s.step} className="flex items-start gap-3">
                  <div className="w-7 h-7 rounded-full bg-purple-500/20 text-purple-400 flex items-center justify-center text-xs font-bold shrink-0">{s.step}</div>
                  <div>
                    <p className="text-sm font-semibold text-white">{s.title}</p>
                    <p className="text-xs text-zinc-500" style={{ fontWeight: 300 }}>{s.desc}</p>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </section>

      <div className="max-w-4xl mx-auto h-px bg-gradient-to-r from-transparent via-white/10 to-transparent" />

      {/* ═══════════════════════════════════════════════════════════
          Platform Capabilities
          ═══════════════════════════════════════════════════════════ */}
      <section className="py-24 px-6">
        <div className="max-w-6xl mx-auto">
          <p className="text-xs text-zinc-500 uppercase tracking-[0.25em] font-medium mb-4 text-center">Platform</p>
          <h2 className="text-3xl md:text-4xl font-bold tracking-tight mb-4 text-white text-center">And everything else you need</h2>
          <p className="text-zinc-500 text-center mb-16 max-w-2xl mx-auto" style={{ fontWeight: 300 }}>
            Beyond the five pillars, Stryda includes a complete set of platform capabilities.
          </p>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            <FeatureCard icon={LayoutTemplate} title="Template Library" desc="Pre-built workflow templates for common use cases. Clone, customize, and deploy in minutes. Customer support, content moderation, lead qualification, and more." color="bg-violet-500/10 text-violet-400" />
            <FeatureCard icon={Plug} title="Integrations" desc="Connect Slack, Gmail, Google Sheets, Notion, and more. OAuth-based connections with encrypted token storage. Webhook endpoints for custom integrations." color="bg-blue-500/10 text-blue-400" />
            <FeatureCard icon={Key} title="BYOK (Bring Your Own Key)" desc="Use your own Anthropic or OpenAI API keys. Keys encrypted at rest with Fernet. Test connection before saving. Use platform keys or your own — your choice." color="bg-amber-500/10 text-amber-400" />
            <FeatureCard icon={Bell} title="Notifications" desc="In-app, Slack, and email notifications for approvals, budget alerts, run completions, and failures. Never miss a critical event." color="bg-pink-500/10 text-pink-400" />
            <FeatureCard icon={Activity} title="Run History & Monitoring" desc="Full execution history for every workflow. Per-node results, token counts, costs, duration. Live status tracking with auto-refresh." color="bg-cyan-500/10 text-cyan-400" />
            <FeatureCard icon={Eye} title="Approval Dashboard" desc="Centralized view of all pending approvals. Full context display with AI outputs. Approve or reject with one click. Automatic timeout policies." color="bg-orange-500/10 text-orange-400" />
            <FeatureCard icon={BarChart3} title="Cost Analytics" desc="Daily spend charts, per-workflow breakdown, per-model breakdown. Budget utilization tracking. Alert thresholds at any percentage." color="bg-emerald-500/10 text-emerald-400" />
            <FeatureCard icon={Lock} title="Security" desc="Firebase Auth with Google OAuth and email/password. JWT token verification. Encrypted API key storage. Role-based access (coming soon)." color="bg-red-500/10 text-red-400" />
            <FeatureCard icon={Webhook} title="Webhooks & API" desc="Trigger workflows via HTTP. Full REST API for programmatic access. Platform API keys for server-to-server integration." color="bg-teal-500/10 text-teal-400" />
          </div>
        </div>
      </section>

      {/* ─── CTA ─── */}
      <section className="py-24 px-6 text-center relative overflow-hidden">
        <div className="absolute inset-0" style={{ background: 'radial-gradient(ellipse 60% 50% at 50% 100%, rgba(124,58,237,0.06), transparent)' }} />
        <div className="relative z-10">
          <h2 className="text-3xl md:text-4xl font-bold mb-4 text-white">Ready to build?</h2>
          <p className="text-zinc-500 mb-8 max-w-lg mx-auto" style={{ fontWeight: 300 }}>
            Every feature above is included in every plan. No feature gating. No per-task fees.
          </p>
          <div className="flex flex-col sm:flex-row items-center justify-center gap-4">
            <Link to="/login" className="group flex items-center gap-2 bg-white text-black font-semibold px-8 py-4 rounded-full hover:bg-zinc-100 transition-all duration-300">
              Start building free <ArrowRight size={16} className="group-hover:translate-x-1 transition-transform" />
            </Link>
            <Link to="/pricing" className="text-zinc-400 hover:text-white font-medium px-8 py-4 rounded-full border border-white/10 hover:border-white/20 transition-all duration-300">
              View pricing
            </Link>
          </div>
        </div>
      </section>

      <Footer />
    </div>
  );
}
