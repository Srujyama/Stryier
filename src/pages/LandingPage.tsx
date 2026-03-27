import { Link } from 'react-router-dom';
import { useAuthStore } from '../stores/authStore';
import {
  ArrowRight, Play, Check, X, GitBranch, Shield, DollarSign,
  Bot, Zap, Clock, Webhook, Layers, Brain, Database,
  BookOpen, ChevronRight, Sparkles, Globe,
} from 'lucide-react';

function Logo({ size = 24 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" fill="none">
      <rect x="22" y="4" width="20" height="16" rx="4" fill="#2D8CFF"/>
      <path d="M32 20L32 30" stroke="#1a1a2e" strokeWidth="3.5" strokeLinecap="round"/>
      <path d="M14 30L50 30" stroke="#1a1a2e" strokeWidth="3.5" strokeLinecap="round"/>
      <path d="M14 30L14 40" stroke="#1a1a2e" strokeWidth="3.5" strokeLinecap="round"/>
      <path d="M50 30L50 40" stroke="#1a1a2e" strokeWidth="3.5" strokeLinecap="round"/>
      <rect x="4" y="40" width="20" height="16" rx="4" fill="#34C759"/>
      <rect x="40" y="40" width="20" height="16" rx="4" fill="#7B61FF"/>
    </svg>
  );
}

export default function LandingPage() {
  const { guestLogin, loading, error } = useAuthStore();

  return (
    <div className="min-h-screen bg-white text-slate-900">
      {/* ── Nav ── */}
      <nav className="sticky top-0 z-50 bg-white/80 backdrop-blur-lg border-b border-slate-100">
        <div className="max-w-6xl mx-auto px-6 h-16 flex items-center justify-between">
          <Link to="/" className="flex items-center gap-2.5">
            <Logo size={28} />
            <span className="text-lg font-bold tracking-tight">Stryda</span>
          </Link>
          <div className="hidden md:flex items-center gap-8 text-sm text-slate-600">
            <Link to="/features" className="hover:text-slate-900 transition-colors">Features</Link>
            <Link to="/pricing" className="hover:text-slate-900 transition-colors">Pricing</Link>
            <Link to="/docs" className="hover:text-slate-900 transition-colors">Docs</Link>
          </div>
          <div className="flex items-center gap-3">
            <Link to="/login" className="text-sm text-slate-600 hover:text-slate-900 px-3 py-2">Log in</Link>
            <Link to="/login" className="text-sm bg-slate-900 text-white font-medium px-4 py-2 rounded-lg hover:bg-slate-800 transition-colors">Start free</Link>
          </div>
        </div>
      </nav>

      {/* ── Hero ── */}
      <section className="pt-24 pb-20 px-6">
        <div className="max-w-4xl mx-auto text-center">
          <div className="inline-flex items-center gap-2 bg-violet-50 text-violet-700 text-sm font-medium px-4 py-1.5 rounded-full mb-8">
            <Sparkles size={14} /> Builder + HITL + Cost + Memory + Brain
          </div>
          <h1 className="text-5xl md:text-7xl font-bold tracking-tight leading-[1.05] mb-6">
            Stryda builds AI agents.<br />
            <span className="text-violet-600">AI agents use Stryda.</span>
          </h1>
          <p className="text-xl text-slate-500 leading-relaxed mb-10 max-w-2xl mx-auto">
            The all-in-one platform to build, control, budget, remember, and reason with AI agent workflows.
            No code. $29/month flat. Every feature your competitors charge extra for.
          </p>

          {error && (
            <div className="max-w-md mx-auto mb-6 bg-red-50 border border-red-200 text-red-700 px-4 py-3 rounded-lg text-sm">{error}</div>
          )}

          <div className="flex flex-col sm:flex-row items-center justify-center gap-3 mb-4">
            <Link to="/login" className="flex items-center gap-2 bg-slate-900 text-white font-medium px-7 py-3.5 rounded-lg hover:bg-slate-800 transition-colors text-base">
              Start building free <ArrowRight size={16} />
            </Link>
            <button onClick={() => guestLogin()} disabled={loading}
              className="flex items-center gap-2 bg-white text-slate-700 font-medium px-7 py-3.5 rounded-lg border border-slate-200 hover:border-slate-300 hover:bg-slate-50 transition-colors text-base disabled:opacity-50">
              <Play size={16} /> {loading ? 'Loading...' : 'Try live demo'}
            </button>
          </div>
          <p className="text-sm text-slate-400">No credit card. Free tier available.</p>
        </div>
      </section>

      {/* ── Product Canvas Showcase ── */}
      <section className="px-6 pb-24">
        <div className="max-w-5xl mx-auto">
          <p className="text-center text-xs text-slate-400 uppercase tracking-widest font-semibold mb-4">PRODUCT</p>
          <h2 className="text-center text-2xl md:text-3xl font-bold mb-3">The Canvas — built for the person who runs the business</h2>
          <p className="text-center text-slate-500 mb-8">Customer Support Agent — a real workflow walkthrough</p>

          <div className="bg-slate-900 rounded-2xl overflow-hidden shadow-xl">
            <div className="flex items-center gap-2 px-5 py-3 border-b border-white/10">
              <div className="flex gap-1.5">
                <div className="w-3 h-3 rounded-full bg-red-500/80" />
                <div className="w-3 h-3 rounded-full bg-amber-500/80" />
                <div className="w-3 h-3 rounded-full bg-emerald-500/80" />
              </div>
              <span className="text-sm text-white/60 flex-1 text-center">Customer Support Triage Agent</span>
              <span className="text-xs bg-emerald-500/20 text-emerald-400 px-2 py-0.5 rounded-full font-medium">Active</span>
            </div>
            <div className="p-8">
              <div className="flex items-center justify-between gap-3 overflow-x-auto pb-4">
                {[
                  { icon: Webhook, label: 'Webhook', sub: 'Email arrives', tag: 'Build', tagColor: 'text-violet-400' },
                  { icon: Database, label: 'Recall Memory', sub: 'Load history', tag: 'Remember', tagColor: 'text-blue-400' },
                  { icon: Globe, label: 'Company Brain', sub: 'Search docs', tag: 'Know', tagColor: 'text-cyan-400' },
                  { icon: Bot, label: 'Claude AI', sub: 'Classify & draft', tag: 'Afford', tagColor: 'text-emerald-400' },
                  { icon: Shield, label: 'Human Gate', sub: 'If refund >$150', tag: 'Control', tagColor: 'text-amber-400', highlighted: true },
                  { icon: Zap, label: 'Send Gmail', sub: 'On approval', tag: '', tagColor: '' },
                  { icon: Layers, label: 'Update HubSpot', sub: 'Annotate record', tag: '', tagColor: '' },
                ].map((n, i) => (
                  <div key={i} className="flex items-center gap-3 shrink-0">
                    <div className={`bg-white/5 border rounded-xl px-4 py-3 min-w-[130px] ${n.highlighted ? 'border-violet-500/50 bg-violet-500/5' : 'border-white/10'}`}>
                      <div className="flex items-center gap-2 mb-1">
                        <n.icon size={14} className="text-white/70" />
                        <span className="text-sm font-semibold text-white">{n.label}</span>
                      </div>
                      <p className="text-xs text-white/40">{n.sub}</p>
                      {n.tag && <p className={`text-xs font-medium mt-1 ${n.tagColor}`}>→ {n.tag}</p>}
                    </div>
                    {i < 6 && <span className="text-white/20 shrink-0">→</span>}
                  </div>
                ))}
              </div>
              <div className="flex items-center justify-between mt-4 pt-4 border-t border-white/5 text-sm">
                <span className="text-white/40">Est. cost: <span className="text-white font-semibold">$0.06/run</span></span>
                <span className="text-white/40">Budget cap: <span className="text-violet-400 font-semibold">$0.50/run</span></span>
              </div>
            </div>
          </div>

          {/* Stats row */}
          <div className="grid grid-cols-4 gap-4 mt-6">
            {[
              { value: '$0.06', label: 'Cost per run', color: 'text-emerald-600' },
              { value: '~80%', label: 'Auto-handled', color: 'text-blue-600' },
              { value: '100%', label: 'Sensitive reviewed', color: 'text-slate-900' },
              { value: '<15min', label: 'Setup time', color: 'text-white', bg: 'bg-violet-500' },
            ].map(s => (
              <div key={s.label} className={`rounded-xl p-5 text-center ${s.bg || 'bg-slate-50'}`}>
                <p className={`text-2xl font-bold ${s.color}`}>{s.value}</p>
                <p className={`text-sm ${s.bg ? 'text-white/80' : 'text-slate-500'}`}>{s.label}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* ── Five Pillars ── */}
      <section className="py-24 px-6 bg-slate-50">
        <div className="max-w-6xl mx-auto">
          <div className="text-center mb-16">
            <h2 className="text-3xl md:text-4xl font-bold tracking-tight mb-4">Five systems. One platform.</h2>
            <p className="text-lg text-slate-500 max-w-2xl mx-auto">Every competitor has one or two. Stryda has all five.</p>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-5 gap-5">
            {[
              { icon: GitBranch, title: 'Builder', desc: 'Visual drag-and-drop workflow canvas. 10+ node types. No code.', color: 'bg-blue-100 text-blue-600' },
              { icon: Shield, title: 'HITL', desc: 'One-click approval gates on any step. Full context for reviewers.', color: 'bg-violet-100 text-violet-600' },
              { icon: DollarSign, title: 'Cost', desc: 'Live cost estimates. Per-run budgets. Auto-pause on overspend.', color: 'bg-emerald-100 text-emerald-600' },
              { icon: Database, title: 'Memory', desc: 'Agents remember past interactions. Customer history. Preferences.', color: 'bg-blue-100 text-blue-600' },
              { icon: Brain, title: 'Brain', desc: 'Company knowledge base. Agents search your docs before acting.', color: 'bg-purple-100 text-purple-600' },
            ].map(f => (
              <div key={f.title} className="bg-white rounded-2xl p-6 border border-slate-200 text-center">
                <div className={`w-12 h-12 rounded-xl flex items-center justify-center mx-auto mb-4 ${f.color}`}><f.icon size={20} /></div>
                <h3 className="font-bold mb-2">{f.title}</h3>
                <p className="text-sm text-slate-500 leading-relaxed">{f.desc}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* ── Competition Table (from your pitch deck) ── */}
      <section className="py-24 px-6">
        <div className="max-w-5xl mx-auto">
          <p className="text-xs text-violet-600 uppercase tracking-widest font-semibold mb-3">COMPETITION</p>
          <h2 className="text-3xl md:text-4xl font-bold tracking-tight mb-3">Every competitor has one or two pieces. We have all five.</h2>
          <p className="text-slate-500 mb-10">The two largest competitors are permanently trapped.</p>

          <div className="border border-slate-200 rounded-2xl overflow-hidden mb-10">
            <table className="w-full text-sm">
              <thead>
                <tr className="bg-slate-50">
                  <th className="text-left p-4 font-medium text-slate-500">Platform</th>
                  <th className="p-4 text-center font-medium text-slate-500">Builder</th>
                  <th className="p-4 text-center font-medium text-slate-500">HITL</th>
                  <th className="p-4 text-center font-medium text-slate-500">Cost</th>
                  <th className="p-4 text-center font-medium text-slate-500">Memory</th>
                  <th className="p-4 text-center font-medium text-slate-500">Brain</th>
                  <th className="p-4 text-center font-medium text-slate-500">Price</th>
                </tr>
              </thead>
              <tbody>
                {[
                  { name: 'Zapier', builder: true, hitl: false, cost: false, memory: false, brain: false, price: '$29.99+ per-task' },
                  { name: 'n8n', builder: true, hitl: 'partial', cost: false, memory: false, brain: false, price: '$60+' },
                  { name: 'Relay.app', builder: true, hitl: true, cost: false, memory: false, brain: false, price: '$138' },
                  { name: 'Make.com', builder: true, hitl: false, cost: false, memory: false, brain: false, price: '$9+ credits' },
                ].map(r => (
                  <tr key={r.name} className="border-t border-slate-100">
                    <td className="p-4 font-medium">{r.name}</td>
                    {[r.builder, r.hitl, r.cost, r.memory, r.brain].map((v, i) => (
                      <td key={i} className="p-4 text-center">
                        {v === true ? <Check size={18} className="text-emerald-500 mx-auto" /> :
                         v === false ? <X size={18} className="text-red-400 mx-auto" /> :
                         <span className="text-amber-500 text-xs font-medium">~</span>}
                      </td>
                    ))}
                    <td className="p-4 text-center text-slate-500">{r.price}</td>
                  </tr>
                ))}
                <tr className="border-t-2 border-violet-200 bg-violet-50/50">
                  <td className="p-4 font-bold flex items-center gap-2">
                    Stryda <span className="text-xs bg-violet-600 text-white px-2 py-0.5 rounded-full">Us</span>
                  </td>
                  {[true, true, true, true, true].map((_, i) => (
                    <td key={i} className="p-4 text-center"><Check size={18} className="text-emerald-500 mx-auto" /></td>
                  ))}
                  <td className="p-4 text-center font-bold">From $29</td>
                </tr>
              </tbody>
            </table>
          </div>

          {/* Competitor callout cards */}
          <div className="grid grid-cols-3 gap-5">
            {[
              { name: 'Zapier', color: 'border-red-200', titleColor: 'text-red-600', title: 'permanently trapped', desc: 'Polling infra costs $15-25/customer/month. $310M revenue on per-task billing they can\'t destroy. Real cost for AI agents: $150-400/mo.' },
              { name: 'n8n', color: 'border-amber-200', titleColor: 'text-amber-600', title: 'going upmarket', desc: '$180M Series C at $2.5B. Going upmarket to Fortune 500. The non-technical user is abandoned. That customer is ours.' },
              { name: 'Relay', color: 'border-violet-200', titleColor: 'text-violet-600', title: 'beatable with speed', desc: 'Has builder + HITL but zero cost control, memory, or brain. 500 customers with templates before they respond.' },
            ].map(c => (
              <div key={c.name} className={`border rounded-xl p-5 ${c.color}`}>
                <h3 className="font-bold mb-2"><span className={c.titleColor}>{c.name} — {c.title}</span></h3>
                <p className="text-sm text-slate-600 leading-relaxed">{c.desc}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* ── The Three Problems ── */}
      <section className="py-24 px-6 bg-slate-50">
        <div className="max-w-4xl mx-auto">
          <h2 className="text-3xl md:text-4xl font-bold tracking-tight text-center mb-16">Three problems every company with AI agents has</h2>
          <div className="space-y-10">
            {[
              { num: '1', title: 'Nobody knows what the agent is doing', desc: 'You turn on your AI agent and it starts doing stuff. But how do you build what it does step by step? Most companies write complicated code or use tools that require an engineer.', solution: 'The Workflow Builder', solutionDesc: 'Imagine a whiteboard. Drag boxes onto it. Each box is a step. Connect with arrows. Deploy. No code. 10 minutes.' },
              { num: '2', title: 'The agent does things it shouldn\'t', desc: 'AI agents make mistakes. Wrong emails, wrong deletions, expensive actions nobody catches in time. Companies find out after the damage is done.', solution: 'Human-in-the-Loop', solutionDesc: 'Toggle approval on any step. Agent stops, sends context, waits. You click Approve or Reject. The important stuff still goes through you.' },
              { num: '3', title: 'The bill is a surprise every month', desc: 'AI agents call ChatGPT or Claude every time they run. 1,000 runs a day = costs add up fast. Most companies have no idea what they\'re spending until the bill arrives.', solution: 'Cost Control', solutionDesc: 'See cost estimates while you build. Set budget caps. If a run gets expensive, it auto-pauses. Dashboard shows every dollar by workflow, day, and model.' },
            ].map(p => (
              <div key={p.num} className="bg-white rounded-2xl p-8 border border-slate-200">
                <div className="flex gap-5">
                  <div className="w-10 h-10 rounded-full bg-red-100 text-red-600 flex items-center justify-center text-sm font-bold shrink-0">{p.num}</div>
                  <div className="flex-1">
                    <h3 className="text-xl font-bold mb-2">{p.title}</h3>
                    <p className="text-slate-500 mb-4">{p.desc}</p>
                    <div className="bg-emerald-50 border border-emerald-200 rounded-xl p-4">
                      <p className="text-sm font-bold text-emerald-700 mb-1">Stryda's answer: {p.solution}</p>
                      <p className="text-sm text-emerald-600">{p.solutionDesc}</p>
                    </div>
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* ── What competitors get wrong — and how Stryda fixes it ── */}
      <section className="py-24 px-6">
        <div className="max-w-5xl mx-auto">
          <h2 className="text-3xl md:text-4xl font-bold tracking-tight text-center mb-4">What people hate about every other tool</h2>
          <p className="text-slate-500 text-center mb-12 max-w-2xl mx-auto">We studied every G2, Capterra, and Reddit review. Here's what's broken — and how Stryda fixes each one.</p>
          <div className="space-y-6">
            {[
              { competitor: 'Zapier', tag: 'no-code', tagColor: 'bg-amber-100 text-amber-700', complaints: [
                { problem: 'Very expensive at scale — task-based pricing burns through budgets fast', fix: 'Flat $29/mo. No per-task fees. Run 10,000 times, same price.' },
                { problem: 'Free plan is nearly useless — 100 tasks/month vanish in days', fix: 'Free tier with real capacity. No silent deactivation.' },
                { problem: 'No version control for Zaps, limited error handling', fix: 'Workflow versioning, auto-retry, and detailed error traces per node.' },
                { problem: 'Debugging complex multi-branch workflows is confusing', fix: 'Step-by-step execution trace. See exactly what every node did, what it cost, and where it stopped.' },
                { problem: 'Controversial billing — users report hidden charges, poor refunds', fix: 'Transparent pricing. See your spend in real time. Budget caps prevent surprise bills.' },
              ]},
              { competitor: 'n8n', tag: 'developer-first', tagColor: 'bg-emerald-100 text-emerald-700', complaints: [
                { problem: 'Steep learning curve — not beginner-friendly for non-developers', fix: 'Built for the business person, not the engineer. Drag, drop, deploy. 10 minutes.' },
                { problem: 'Self-hosting requires real technical skills', fix: 'Fully managed. No servers, no Docker, no updates. We handle infrastructure.' },
                { problem: 'Far fewer integrations than Zapier', fix: 'HTTP Request node connects to any API. Plus native Slack, Gmail, HubSpot, and more.' },
                { problem: 'Documentation sparse for edge cases', fix: '7 documentation sections with real examples, API reference, and code samples.' },
                { problem: 'Multi-user and version control still maturing', fix: 'Team workspaces, role-based access, and workflow versioning from day one.' },
              ]},
              { competitor: 'Mem0', tag: 'infrastructure', tagColor: 'bg-purple-100 text-purple-700', complaints: [
                { problem: 'Not an end-user product — you still have to build the full experience around it', fix: 'Memory is built into the workflow builder. No separate infra to set up.' },
                { problem: 'Free tier allows only 100 memories/month', fix: 'Memory included in every plan. No separate memory billing.' },
                { problem: 'Self-hosting requires owning infrastructure and ops work', fix: 'Memory is managed. Store, search, and recall — all inside the canvas.' },
                { problem: 'Retrieval quality depends on how well you configure embeddings', fix: 'Automatic embedding and retrieval. Works out of the box without ML expertise.' },
              ]},
            ].map(comp => (
              <div key={comp.competitor} className="border border-slate-200 rounded-2xl overflow-hidden">
                <div className="bg-slate-50 px-6 py-4 flex items-center gap-3 border-b border-slate-200">
                  <span className="font-bold text-lg">{comp.competitor}</span>
                  <span className={`text-xs font-medium px-2 py-0.5 rounded-full ${comp.tagColor}`}>{comp.tag}</span>
                </div>
                <div className="divide-y divide-slate-100">
                  {comp.complaints.map((c, i) => (
                    <div key={i} className="grid grid-cols-2 gap-6 px-6 py-4">
                      <div className="flex items-start gap-2">
                        <div className="w-1.5 h-1.5 rounded-full bg-red-400 mt-2 shrink-0" />
                        <p className="text-sm text-slate-600">{c.problem}</p>
                      </div>
                      <div className="flex items-start gap-2">
                        <div className="w-1.5 h-1.5 rounded-full bg-emerald-400 mt-2 shrink-0" />
                        <p className="text-sm text-slate-700 font-medium">{c.fix}</p>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* ── The HTTP-first advantage ── */}
      <section className="py-20 px-6 bg-slate-50">
        <div className="max-w-4xl mx-auto">
          <div className="bg-white border border-slate-200 rounded-2xl p-8">
            <h3 className="text-xl font-bold mb-4">"But Zapier has 8,500 integrations"</h3>
            <p className="text-slate-500 mb-4 leading-relaxed">
              Zapier maintains 8,500+ connectors. That's an enormous engineering team keeping them alive every time Gmail or Salesforce changes their API.
              Most of them break. Users complain constantly about connectors going stale.
            </p>
            <p className="text-slate-500 mb-4 leading-relaxed">
              Stryda takes a different approach: <strong className="text-slate-900">one HTTP Request node that connects to anything with an API</strong> — which is everything.
              Plus native integrations for the apps that matter most: Slack, Gmail, HubSpot, Salesforce, Notion, and more.
            </p>
            <p className="text-slate-700 font-medium">
              Less to maintain. Fewer things that break. And the HTTP node means you're never waiting for us to add an integration — you can connect to any API today.
            </p>
          </div>
        </div>
      </section>

      {/* ── Honest take ── */}
      <section className="py-20 px-6">
        <div className="max-w-4xl mx-auto">
          <h2 className="text-3xl font-bold tracking-tight text-center mb-12">The honest picture</h2>
          <div className="grid grid-cols-2 gap-6">
            <div className="border border-emerald-200 bg-emerald-50/50 rounded-2xl p-6">
              <h3 className="font-bold text-emerald-700 mb-4">Where Stryda is strong today</h3>
              <ul className="space-y-3">
                {[
                  'Visual builder + HITL + cost control bundled at $29/mo — nobody else does this',
                  'AI-native from the ground up (not bolted on like Zapier)',
                  'Memory and knowledge base built into the workflow canvas',
                  'Flat pricing that doesn\'t punish you for running more workflows',
                  'Real-time cost tracking before, during, and after execution',
                  'Free tier you can actually try with zero risk',
                ].map(s => (
                  <li key={s} className="flex items-start gap-2 text-sm text-emerald-800">
                    <Check size={14} className="text-emerald-500 shrink-0 mt-0.5" /> {s}
                  </li>
                ))}
              </ul>
            </div>
            <div className="border border-slate-200 rounded-2xl p-6">
              <h3 className="font-bold text-slate-700 mb-4">Where we're still growing</h3>
              <ul className="space-y-3">
                {[
                  'Fewer native integrations than Zapier (HTTP node covers the gap)',
                  'Newer product — rapidly shipping but still building battle-tested reliability',
                  'Smaller template library (growing every week as users publish workflows)',
                  'Community is early — not yet the ecosystem of Zapier or n8n',
                ].map(s => (
                  <li key={s} className="flex items-start gap-2 text-sm text-slate-600">
                    <ArrowRight size={14} className="text-slate-400 shrink-0 mt-0.5" /> {s}
                  </li>
                ))}
              </ul>
              <p className="text-xs text-slate-400 mt-4">We'd rather be honest than overpromise. Every startup SaaS tool starts here — Notion, Linear, Airtable all did. The question is whether the core bundle is worth it at $29/mo. Try it and decide.</p>
            </div>
          </div>
        </div>
      </section>

      {/* ── Who uses it ── */}
      <section className="py-24 px-6 bg-slate-50">
        <div className="max-w-5xl mx-auto">
          <h2 className="text-3xl font-bold text-center mb-12">Built for real work</h2>
          <div className="grid grid-cols-3 gap-5">
            {[
              { title: 'Marketing agencies', desc: 'AI writes and sends client reports. Stryda makes sure the AI asks before sending anything to a client.' },
              { title: 'Sales startups', desc: 'AI qualifies leads automatically. Stryda caps how much it spends and shows which leads it\'s working on.' },
              { title: 'Operations teams', desc: 'AI processes invoices. Stryda makes sure a human approves any payment above $500.' },
              { title: 'Support teams', desc: 'AI triages tickets and drafts responses. Stryda remembers past interactions so agents don\'t repeat questions.' },
              { title: 'Content teams', desc: 'AI moderates user content. Stryda flags borderline cases for human review. 100% sensitive content reviewed.' },
              { title: 'Finance teams', desc: 'AI processes expenses and reconciliations. Stryda tracks every API call cost and pauses on anomalies.' },
            ].map(u => (
              <div key={u.title} className="bg-white border border-slate-200 rounded-xl p-5">
                <h3 className="font-bold mb-2">{u.title}</h3>
                <p className="text-sm text-slate-500 leading-relaxed">{u.desc}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* ── CTA ── */}
      <section className="py-24 px-6 bg-slate-900 text-white">
        <div className="max-w-3xl mx-auto text-center">
          <h2 className="text-3xl md:text-4xl font-bold tracking-tight mb-4">Stop losing money on uncontrolled AI agents</h2>
          <p className="text-lg text-slate-400 mb-3">Stryda is the simple, cheap tool that lets any company build AI agent workflows visually, stay in control of what the agents do, and never get surprised by the bill.</p>
          <p className="text-sm text-slate-500 mb-8">$29/month flat. No per-task fees. All five systems included.</p>
          <div className="flex flex-col sm:flex-row items-center justify-center gap-3">
            <Link to="/login" className="flex items-center gap-2 bg-white text-slate-900 font-medium px-7 py-3.5 rounded-lg hover:bg-slate-100 transition-colors text-base">
              Start building free <ArrowRight size={16} />
            </Link>
            <Link to="/docs" className="flex items-center gap-2 text-slate-400 hover:text-white font-medium px-6 py-3.5 rounded-lg border border-slate-700 hover:border-slate-600 transition-colors">
              <BookOpen size={16} /> Read the docs
            </Link>
          </div>
        </div>
      </section>

      {/* ── Footer ── */}
      <footer className="py-12 px-6 border-t border-slate-100">
        <div className="max-w-6xl mx-auto flex flex-col md:flex-row items-center justify-between gap-8">
          <div className="flex items-center gap-2.5"><Logo size={22} /><span className="font-bold">Stryda</span></div>
          <div className="flex items-center gap-8 text-sm text-slate-500">
            <Link to="/features" className="hover:text-slate-900 transition-colors">Features</Link>
            <Link to="/pricing" className="hover:text-slate-900 transition-colors">Pricing</Link>
            <Link to="/docs" className="hover:text-slate-900 transition-colors">Docs</Link>
            <Link to="/how-it-works" className="hover:text-slate-900 transition-colors">How It Works</Link>
          </div>
          <p className="text-sm text-slate-400">&copy; 2025 Stryda Inc.</p>
        </div>
      </footer>
    </div>
  );
}
